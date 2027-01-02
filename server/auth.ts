// Signs people in through a login provider, with a passkey, or either, and
// keeps them signed in with the app's own session cookie.
import { Refusal, signedOut } from "./errors.ts";
import { cookieOf, json, nothing, readJson, textIn, type Handler, type Params, type Routes } from "./http.ts";
import { languageOf } from "./language.ts";
import type { Live } from "./live.ts";
import { Provider, type Pending } from "./oidc.ts";
import { BadPasskey, challengeIn, checkNew, checkUsed, readAnswer, type Site } from "./passkey.ts";
import { fromBase64, hashToken, sameSecret, toBase64 } from "./secrets.ts";
import { findInvite } from "./sharing.ts";
import { deleteAccount, handovers, RECENT } from "./leave.ts";
import { MINUTE, type Store } from "./store.ts";
import { addPasskey, createChallenge, createLink, createSession, deleteOtherSessions, deleteSession, DEVICE_LINK_TTL, findLink, findSession, needsSetup, passkeysOf, passkeySession, removePasskey, signedInBy, takeSignIn, type User, type Wish } from "./users.ts";

const LOGIN_TTL = 10 * MINUTE;
const CALLBACK = "/auth/callback";
const MAX_ANSWER = 64 << 10;

/** What people are told who sign in, in the app's language. */
export interface Texts {
  /** The title of a page with one of the reasons below, and the link from there to the app. */
  failed: string;
  back: string;
  /** The login provider can't be reached, or didn't want to. */
  unreachable: string;
  refused: string;
  expired: string;
  incomplete: string;
  /** What to call users whose provider has no name for them. */
  unnamed: string;
  unknownPasskey: string;
  /** The setup code is wrong. */
  setupCode: string;
  /** It took too long, or the link was used. */
  late: string;
  /** The last passkey can't be removed. */
  lastPasskey: string;
  badPasskey: string;
}

export interface AuthConfig {
  publicUrl: URL;
  /** The OIDC provider, if there is one. */
  provider?: { issuer: string; id: string; secret: string };
  /** Reaches the provider, if not every address is open to the server. */
  fetchProvider?: typeof fetch;
  sessionTtl: number;
  /** Missing if there are no passkeys. */
  site?: Site;
  /** The apps for iPhone that may use the site's passkeys, each as Apple calls it: the id of its team, a dot, and its own. */
  appleApps?: string[];
  /** Lets someone create the first account with a passkey. Everyone else is invited. */
  setupCode: string;
}

export interface Session {
  user: User;
  /** When they signed in. */
  created: number;
  /** When it ends. */
  expires: number;
}

export type SignedIn = (session: Session, request: Request, params: Params) => Response | Promise<Response>;

/** What of an app matters here. */
interface SaysIt {
  id: string;
  name: string;
  texts: Texts;
  languages?: Record<string, Texts>;
  tools?: unknown;
}

export class Auth {
  /** The names of its cookies start with this, so changing it signs everyone out. */
  private readonly app: SaysIt;
  private readonly config: AuthConfig;
  private readonly store: Store;
  private readonly live: Live;
  private readonly provider: Provider | undefined;

  constructor(app: SaysIt, config: AuthConfig, store: Store, live: Live) {
    this.app = app;
    this.config = config;
    this.store = store;
    this.live = live;
    this.provider = config.provider && new Provider({ ...config.provider, redirect: new URL(CALLBACK, config.publicUrl).href }, config.fetchProvider);
  }

  /** What to say to whoever sent this, in their language if the app has it. */
  private texts(request: Request): Texts {
    const { id, texts, languages = {} } = this.app;
    return languages[languageOf(request, id, Object.keys(languages)) ?? ""] ?? texts;
  }

  session(request: Request): Session | undefined {
    const token = cookieOf(request, `${this.app.id}_session`);
    return token ? findSession(this.store, token) : undefined;
  }

  /** Only lets a request through that's from someone who is signed in. */
  signedIn(handler: SignedIn): Handler {
    return (request, params) => {
      const session = this.session(request);
      if (!session) throw signedOut();
      return handler(session, request, params);
    };
  }

  register(routes: Routes): void {
    if (this.provider) {
      routes.add("GET /auth/login", (request) => this.login(this.provider!, request));
      routes.add(`GET ${CALLBACK}`, (request) => this.callback(this.provider!, request));
    }
    if (this.config.site) this.registerPasskeys(routes, this.config.site);
    routes.add("GET /auth/options", () => json({ provider: !!this.provider, passkeys: !!this.config.site, setup: !!this.config.site && !!this.config.setupCode && needsSetup(this.store), ...(this.app.tools ? { agents: true } : {}) }));
    // What an invitation is to and who it's from, for someone who has its link and isn't signed in yet.
    routes.add("GET /auth/invites/:token", (_, { token }) => json(findInvite(this.store, hashToken(token!))));
    routes.add("POST /auth/logout", (request) => {
      const token = cookieOf(request, `${this.app.id}_session`);
      if (token) deleteSession(this.store, token);
      return this.withCookie(nothing(), "session", "/", "", 0);
    });
    routes.add("DELETE /auth/sessions", this.signedIn(({ user }, request) => {
      deleteOtherSessions(this.store, user.id, cookieOf(request, `${this.app.id}_session`)!);
      this.live.disconnect(user.id);
      return nothing();
    }));
    const isRecent = ({ created }: Session) => this.store.now() - created < RECENT;
    routes.add("GET /api/account", this.signedIn((session) => json({ recent: isRecent(session), handovers: handovers(this.store, session.user.id) })));
    routes.add("DELETE /api/account", this.signedIn(async (session, request) => {
      const { user } = session;
      // Someone else may have signed in since the page was opened.
      if (textIn(await readJson(request), "user") !== user.id) throw new Refusal(409, "signed in as someone else");
      if (!isRecent(session)) throw signedOut();
      this.live.notify(deleteAccount(this.store, user.id));
      this.live.disconnect(user.id);
      return this.withCookie(nothing(), "session", "/", "", 0);
    }));
  }

  // With a login provider

  private async login(provider: Provider, request: Request): Promise<Response> {
    try {
      const { url, pending } = await provider.begin();
      const back = safeReturn(new URL(request.url).searchParams.get("return"));
      return this.withCookie(redirect(url), "login", "/auth/", toBase64(JSON.stringify({ ...pending, return: back })), LOGIN_TTL);
    } catch (err) {
      return this.fail(request, 502, (texts) => texts.unreachable, err);
    }
  }

  private async callback(provider: Provider, request: Request): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const pending = readPending(cookieOf(request, `${this.app.id}_login`));
    if (!pending || !sameSecret(query.get("state") ?? "", pending.state)) return this.fail(request, 400, (texts) => texts.expired, "no such login");
    const done = (res: Response) => this.withCookie(res, "login", "/auth/", "", 0);
    if (query.get("error")) return done(this.fail(request, 403, (texts) => texts.refused, `${query.get("error")}: ${query.get("error_description")}`));
    let token: string;
    try {
      const { issuer, subject, name, email } = await provider.finish(query.get("code") ?? "", pending);
      const user = signedInBy(this.store, issuer, subject, name || this.texts(request).unnamed, email);
      token = this.store.transaction(() => createSession(this.store, user.id, this.config.sessionTtl));
    } catch (err) {
      return done(this.fail(request, 502, (texts) => texts.incomplete, err));
    }
    return this.withSession(done(redirect(safeReturn(pending.return))), token);
  }

  /** A page that says why signing in didn't work. The reason is for the log. */
  private fail(request: Request, status: number, why: (texts: Texts) => string, reason: unknown): Response {
    const texts = this.texts(request);
    const message = why(texts);
    console.warn("login failed:", message, reason);
    const { name } = this.app;
    const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>${escape(name)}</title><h1>${escape(texts.failed)}</h1><p>${escape(message)}</p><p><a href="/">${escape(texts.back)}</a></p>`;
    return new Response(page, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }

  // With passkeys

  private registerPasskeys(routes: Routes, site: Site): void {
    const { store } = this;
    const { sessionTtl } = this.config;
    const answering = (handler: Handler): Handler => async (request, params) => {
      try {
        return await handler(request, params);
      } catch (err) {
        if (!(err instanceof BadPasskey)) throw err;
        console.warn("passkey refused:", err.reason);
        throw new Refusal(422, this.texts(request).badPasskey);
      }
    };
    // An iPhone only lets an app use a site's passkeys if the site names the app
    // here. Apple's servers ask, and not the phone, and they keep the answer for a while.
    const apps = this.config.appleApps ?? [];
    if (apps.length > 0) routes.add("GET /.well-known/apple-app-site-association", () => json({ webcredentials: { apps } }));
    routes.add("POST /auth/passkeys/signin/challenge", () => json({ challenge: createChallenge(store, { purpose: "signin" }).challenge, site: site.id }));
    routes.add("POST /auth/passkeys/signin", answering(async (request) => {
      const answer = readAnswer(await readJson(request, MAX_ANSWER));
      const challenge = challengeIn(answer);
      const id = toBase64(answer.id);
      const passkey = takeSignIn(store, challenge, id);
      if (!passkey) throw new Refusal(422, this.texts(request).unknownPasskey);
      checkUsed(site, challenge, passkey.publicKey, answer);
      if (answer.user.length > 0 && answer.user.toString() !== passkey.user) throw new BadPasskey("it's someone else's");
      const { token, user } = passkeySession(store, id, sessionTtl);
      return this.withSession(json(user), token);
    }));
    routes.add("POST /auth/passkeys/challenge", async (request) => {
      const { challenge, user } = createChallenge(store, this.wish(request, await readJson(request, MAX_ANSWER)));
      const known = passkeysOf(store, user.id).map((p) => p.id);
      return json({ challenge, site: site.id, user, ...(known.length > 0 && { known }) });
    });
    routes.add("POST /auth/passkeys", answering(async (request) => {
      const body = await readJson(request, MAX_ANSWER);
      const answer = readAnswer(body);
      const challenge = challengeIn(answer);
      checkNew(site, challenge, answer);
      const passkey = { id: toBase64(answer.id), publicKey: answer.publicKey, name: textIn(body, "name") };
      const added = addPasskey(store, challenge, this.session(request)?.user.id, passkey, sessionTtl);
      if (!added) throw new Refusal(422, this.texts(request).late);
      this.live.notify(added.affected);
      const { user, scope, type, token } = added;
      const res = json({ user, scope, type });
      return token ? this.withSession(res, token) : res;
    }));
    routes.add("GET /auth/links/:token", (_, { token }) => json({ name: findLink(store, hashToken(token!)).name }));

    routes.add("GET /auth/passkeys", this.signedIn(({ user }) => json(passkeysOf(store, user.id))));
    routes.add("DELETE /auth/passkeys/:id", this.signedIn(({ user }, request, { id }) => {
      removePasskey(store, user.id, id!, !!this.provider, this.texts(request).lastPasskey);
      return nothing();
    }));
    routes.add("POST /auth/links", this.signedIn(({ user }) => json({ token: createLink(store, user.id, DEVICE_LINK_TTL) })));
  }

  /** What a request for a new passkey is for. One of the fields says what entitles them to it. Without any it's for whoever is signed in. */
  private wish(request: Request, body: Record<string, unknown>): Wish {
    const [name, setup, invite, link] = ["name", "setup", "invite", "link"].map((field) => textIn(body, field)) as [string, string, string, string];
    if (setup) {
      if (!this.config.setupCode || !sameSecret(setup, this.config.setupCode)) throw new Refusal(422, this.texts(request).setupCode);
      return { purpose: "setup", name };
    }
    if (invite) return { purpose: "invite", name, token: invite };
    if (link) return { purpose: "link", token: link };
    const session = this.session(request);
    if (!session) throw signedOut();
    return { purpose: "add", user: session.user };
  }

  // Cookies

  private withSession(res: Response, token: string): Response {
    return this.withCookie(res, "session", "/", token, this.config.sessionTtl);
  }

  /** Without a time to live, it's deleted. */
  private withCookie(res: Response, name: string, path: string, value: string, ttl: number): Response {
    const secure = this.config.publicUrl.protocol === "https:" ? "; Secure" : "";
    res.headers.append("Set-Cookie", `${this.app.id}_${name}=${value}; Path=${path}; Max-Age=${Math.floor(ttl / 1000)}; HttpOnly${secure}; SameSite=Lax`);
    return res;
  }
}

const redirect = (to: string): Response => new Response(null, { status: 302, headers: { Location: to } });

function readPending(cookie: string | undefined): (Pending & { return: string }) | undefined {
  try {
    const p = JSON.parse(fromBase64(cookie)?.toString() ?? "");
    return [p.state, p.nonce, p.verifier, p.return].every((v) => typeof v === "string" && v) ? p : undefined;
  } catch {
    return undefined;
  }
}

/** Only lets a login end on a path of this site. */
function safeReturn(path: string | null): string {
  return path && /^\/(?!\/)[^\\\r\n\t]*$/.test(path) && URL.parse(path, "http://x")?.host === "x" ? path : "/";
}

const escape = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
