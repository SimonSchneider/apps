// The server that all apps share. An app only says what differs: its name, its
// types, its texts, and whatever it answers itself.
import type { Declaration, Declared } from "../web/platform/define.ts";
import { FILE_VERSION, type Json, type Op } from "../web/platform/sync/protocol.ts";
import { AGENT_PATH, Agents } from "./agents.ts";
import { Auth, type Session, type SignedIn, type Texts } from "./auth.ts";
import { backupTokens, createBackupToken, exportAll, removeBackupToken, useBackupToken } from "./backups.ts";
import type { Config } from "./config.ts";
import { migrate, type Database, type Migration } from "./database.ts";
import { Invalid, NotFound, Refusal } from "./errors.ts";
import { serveFile, type Files } from "./files.ts";
import { bearer, failure, isForged, isObject, json, nothing, readBytes, readJson, Routes, textIn, type Handler, type Params } from "./http.ts";
import { Live } from "./live.ts";
import { answerAgent } from "./mcp.ts";
import type { FetchPublic } from "./outside.ts";
import { hashToken } from "./secrets.ts";
import { acceptInvite, createAccountInvite, createInvite, deleteInvite, findInvite, readRole, removeMember, setMemberRole, shareWithHousehold, sharing, unshareWithHousehold } from "./sharing.ts";
import { DAY, Store } from "./store.ts";
import { tables } from "./tables.ts";
import { serveUpload, Uploads, type Bytes, type UploadRules } from "./uploads.ts";
import { useTool, type Tools } from "./tools.ts";

export interface App {
  /** What its settings and cookies start with. Never change it. */
  id: string;
  name: string;
  schema: Declaration<Record<string, Declared>>;
  /** What people are told who sign in. */
  texts: Texts;
  /** In an app with more than one language: the same in each of them, by its code, such as "sv". texts is for people who read none of them. */
  languages?: Record<string, Texts>;
  /** What the web app may load from elsewhere: "img-src 'self' data:; connect-src 'self'". */
  policy: string;
  /** Everyone with an account can invite others to one. For apps that don't share anything. */
  accountInvites?: boolean;
  /** How long people stay signed in without using the app, unless a setting says otherwise. */
  sessionTtl?: string;
  /** What programs with a user's backup token get, if it isn't just everything that they can see. What it's from is added. */
  backup?: (store: Store, user: string) => object;
  /** What AI agents can do for a user who lets them. */
  tools?: Tools;
  /** The photos and other files that people can add, in an app that takes them. */
  uploads?: UploadRules;
  /** Adds what only this app answers, and what it does in the background. */
  routes?: (server: Server) => void;
}

/** What an app does in the background, a little at a time. Wherever it runs may end in between. */
export interface Work {
  /** Does a small part of what there is to do, and returns how many milliseconds to wait before the next, unless the app wakes it. */
  step(): Promise<number>;
  /** Cleans up, once a day. */
  tidy?(): void | Promise<void>;
}

/** What the build adds to an app. */
export interface Built {
  files: Files;
  migrations: Migration[];
}

export class Server {
  readonly store: Store;
  readonly config: Config;
  readonly routes = new Routes();
  /** The web app. */
  files: Files;
  /** For addresses that people give. */
  readonly fetchPublic: FetchPublic;
  work?: Work;
  /** Has the next step of the work come soon. Whoever runs the server says how. */
  wake = (): void => {};
  private readonly app: App;
  private readonly live = new Live();
  private readonly auth: Auth;
  private readonly uploads: Uploads | undefined;

  /** @param bytes where the files go that people add, for an app that takes them */
  constructor(app: App, built: Built, config: Config, db: Database, fetchPublic: FetchPublic, bytes?: Bytes) {
    migrate(db, built.migrations, tables);
    this.app = app;
    this.config = config;
    this.files = built.files;
    this.fetchPublic = fetchPublic;
    this.store = new Store(db, app.schema);
    this.auth = new Auth(app, config, this.store, this.live);
    this.auth.register(this.routes);
    this.uploads = app.uploads && new Uploads(this.store, app.uploads, bytes);
    this.register();
    app.routes?.(this);
    if (this.uploads) this.tidyUploads(this.uploads);
  }

  /** Answers a request. */
  async handle(request: Request): Promise<Response> {
    const res = await this.answer(request);
    res.headers.set("Content-Security-Policy", `default-src 'self'; ${this.app.policy}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`);
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("Referrer-Policy", "same-origin");
    return res;
  }

  private async answer(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (isForged(request, this.config.publicUrl.origin)) return new Response("This request came from another website.\n", { status: 403 });
    const private_ = /^\/(api|auth)\//.test(pathname);
    const route = this.routes.find(request.method, pathname);
    let res: Response;
    try {
      if (route) res = await route.handler(request, route.params);
      else if (private_) throw new NotFound();
      else if (request.method !== "GET" && request.method !== "HEAD") throw new Refusal(405, "method not allowed");
      else return serveFile(this.files, pathname);
    } catch (err) {
      res = failure(err);
    }
    if (private_ && route) res.headers.set("Cache-Control", "no-store");
    return res;
  }

  /** Has these users' devices sync. */
  notify(users: string[]): void {
    this.live.notify(users);
  }

  /** Ends what would hold up a shutdown. */
  stop(): void {
    this.live.end();
  }

  /** Only lets a request through that's from someone who is signed in. */
  signedIn(route: string, handler: SignedIn): void {
    this.routes.add(route, this.auth.signedIn(handler));
  }

  /** Answers with a file that people added. It's for an app's own routes, which have to know that whoever asks may see it. */
  async file(id: string): Promise<Response> {
    if (!this.uploads) throw new NotFound();
    return serveUpload(await this.uploads.open(id));
  }

  private register(): void {
    const { store } = this;
    this.routes.add("GET /healthz", () => {
      store.check();
      return new Response("ok\n");
    });
    this.signedIn("GET /api/me", ({ user }) => json(user));
    this.signedIn("GET /api/events", ({ user, expires }, request) => this.live.stream(user.id, new URL(request.url).searchParams.get("device") ?? "", expires - store.now()));
    this.signedIn("POST /api/sync", (session, request) => this.sync(session, request));

    const changed = (affected: string[]): Response => {
      this.notify(affected);
      return nothing();
    };
    this.signedIn("GET /api/scopes/:scope/sharing", ({ user }, _, { scope }) => json(sharing(store, user.id, scope!)));
    this.signedIn("POST /api/scopes/:scope/invites", async ({ user }, request, { scope }) => json({ token: createInvite(store, user.id, scope!, readRole((await readJson(request))["role"])) }, 201));
    this.signedIn("DELETE /api/scopes/:scope/invites/:invite", ({ user }, _, { scope, invite }) => {
      deleteInvite(store, user.id, scope!, invite!);
      return nothing();
    });
    this.signedIn("PUT /api/scopes/:scope/members/:member", async ({ user }, request, { scope, member }) => changed(setMemberRole(store, user.id, scope!, member!, readRole((await readJson(request))["role"]))));
    this.signedIn("DELETE /api/scopes/:scope/members/:member", ({ user }, _, { scope, member }) => changed(removeMember(store, user.id, scope!, member!)));
    if (store.households) {
      this.signedIn("PUT /api/scopes/:scope/households/:household", async ({ user }, request, { scope, household }) =>
        changed(shareWithHousehold(store, user.id, scope!, household!, readRole((await readJson(request))["role"]))));
      this.signedIn("DELETE /api/scopes/:scope/households/:household", ({ user }, _, { scope, household }) => changed(unshareWithHousehold(store, user.id, scope!, household!)));
    }
    this.signedIn("GET /api/invites/:token", (_session, _, { token }) => json(findInvite(store, hashToken(token!))));
    this.signedIn("POST /api/invites/:token/accept", ({ user }, _, { token }) => {
      const { invite, affected } = acceptInvite(store, user.id, token!);
      this.notify(affected);
      return json(invite);
    });
    if (this.app.accountInvites) this.signedIn("POST /api/invites", ({ user }) => json({ token: createAccountInvite(store, user.id) }, 201));
    this.registerBackups(this.app.backup ?? ((store, user) => ({ ...exportAll(store, user), ...(this.uploads && { uploads: this.uploads.of(user) }) })));
    if (this.app.tools) this.registerAgents(this.app.tools);
    if (this.uploads) this.registerUploads(this.uploads, this.app.uploads!.max);
  }

  private registerUploads(uploads: Uploads, max: number): void {
    this.signedIn("GET /api/uploads/:id", async ({ user }, _, { id }) => serveUpload(await uploads.read(user.id, id!)));
    this.signedIn("PUT /api/uploads/:id", async ({ user }, request, { id }) => {
      const { data, more } = await readBytes(request, max);
      if (more) throw new Refusal(413, "too large");
      this.notify(await uploads.add(user.id, id!, data));
      return nothing();
    });
    // A program that backs up gets the export first, which lists the files,
    // and then each file that it doesn't have yet. They never change, and
    // asking for them one by one keeps every answer small.
    this.routes.add("GET /api/backup/uploads/:id", this.withBackupToken(async (user, _, { id }) => serveUpload(await uploads.read(user, id!))));
  }

  /** Has the files that nothing refers to any more deleted, along with what the app cleans up itself. */
  private tidyUploads(uploads: Uploads): void {
    const own = this.work;
    this.work = {
      step: own ? () => own.step() : async () => DAY,
      async tidy() {
        await own?.tidy?.();
        await uploads.tidy();
      },
    };
  }

  private async sync({ user }: Session, request: Request): Promise<Response> {
    const body = await readJson(request);
    // Someone else signed in on this device. Their session must not upload the
    // previous person's edits.
    if (textIn(body, "user") !== user.id) throw new Refusal(409, "signed in as someone else");
    const { response, affected } = this.store.sync(user.id, readOps(body["ops"]), readCursors(body["cursors"]));
    this.live.notify(affected, textIn(body, "device"));
    return json(response);
  }

  private registerAgents(tools: Tools): void {
    const agents = new Agents(this.store, this.app.name, this.config.publicUrl.origin);
    agents.register(this.routes, this.auth);
    this.routes.add(`* ${AGENT_PATH}`, async (request) => {
      const user = agents.userOf(request);
      if (user instanceof Response) return user;
      const res = await this.answerAgent(request, user, tools);
      res.headers.set("Cache-Control", "no-store");
      return res;
    });
  }

  /** Answers an agent that works for a user. */
  answerAgent(request: Request, user: string, { instructions, list }: Tools): Promise<Response> {
    const { id, name: title } = this.app;
    return answerAgent(request, { name: id, title, instructions }, list, async (name, args) => {
      const { answer, affected } = await useTool(this, id, user, list.find((t) => t.name === name)!, args);
      this.notify(affected);
      return answer;
    });
  }

  private registerBackups(backup: NonNullable<App["backup"]>): void {
    const { store } = this;
    this.routes.add("GET /api/backup", this.withBackupToken((user) => json({ app: this.app.id, version: FILE_VERSION, ...backup(store, user) })));
    this.signedIn("GET /api/backup/tokens", ({ user }) => json(backupTokens(store, user.id)));
    this.signedIn("POST /api/backup/tokens", ({ user }) => json({ token: createBackupToken(store, user.id) }, 201));
    this.signedIn("DELETE /api/backup/tokens/:id", ({ user }, _, { id }) => {
      removeBackupToken(store, user.id, id!);
      return nothing();
    });
  }

  /** Only lets a request through that has someone's backup token. */
  withBackupToken(handler: (user: string, request: Request, params: Params) => Response | Promise<Response>): Handler {
    return (request, params) => {
      const user = useBackupToken(this.store, bearer(request));
      if (!user) return json({ error: "unknown backup token" }, 401, { "WWW-Authenticate": "Bearer" });
      return handler(user, request, params);
    };
  }
}

/** Checks the form of what a device sent. What the edits say is the store's business. */
function readOps(ops: unknown): Op[] {
  if (ops === undefined || ops === null) return [];
  if (!Array.isArray(ops)) throw new Invalid("ops isn't a list");
  return ops.map((op: unknown): Op => {
    if (!isObject(op)) throw new Invalid("an edit isn't an object");
    const household = textIn(op, "household");
    return {
      type: textIn(op, "type"),
      scope: textIn(op, "scope"),
      id: textIn(op, "id"),
      stamp: textIn(op, "stamp"),
      fields: valuesIn(op, "fields") ?? {},
      ...(op["create"] === true && { create: true }),
      ...(household && { household }),
      ...Object.fromEntries((["was", "add", "take"] as const).flatMap((name) => {
        const values = valuesIn(op, name);
        return values ? [[name, values]] : [];
      })),
    };
  });
}

function valuesIn(op: Record<string, unknown>, name: string): Record<string, Json> | undefined {
  const values = op[name];
  if (values === undefined || values === null) return undefined;
  if (!isObject(values)) throw new Invalid(`${name} isn't an object`);
  return values as Record<string, Json>;
}

function readCursors(cursors: unknown): Map<string, number> {
  if (cursors === undefined || cursors === null) return new Map();
  if (!isObject(cursors) || !Object.values(cursors).every(Number.isSafeInteger)) throw new Invalid("cursors aren't numbers");
  return new Map(Object.entries(cursors as Record<string, number>));
}
