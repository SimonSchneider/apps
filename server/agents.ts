// Lets AI agents and other programs act for a user. They sign in with OAuth 2.1,
// the way MCP clients expect it: they find out from the metadata where to go,
// register, send the user to the app's /connect screen, and trade the code they
// get for tokens.
//
// Anyone may register, as that only means saying one's name. Nothing is kept
// about it: the client's id is what it said. Only what the user agrees to on
// /connect gives access.
import { first } from "./database.ts";
import { Invalid, Refusal } from "./errors.ts";
import { bearer, isObject, json, nothing, readJson, readText, type Routes } from "./http.ts";
import type { Auth } from "./auth.ts";
import { fromBase64, hashToken, newId, newToken, sameSecret, sha256, toBase64 } from "./secrets.ts";
import { DAY, MINUTE, type Store } from "./store.ts";

/** Where agents send their requests. */
export const AGENT_PATH = "/mcp";
const REGISTER_PATH = "/auth/agents/register";
const TOKEN_PATH = "/auth/agents/token";

const MAX_BODY = 64 << 10;
const MAX_CLIENT = 4 << 10;

const CODE_TTL = 5 * MINUTE;
/** How long an agent can go without refreshing its tokens. */
const ACCESS_TTL = 60 * MINUTE;
/** How long an agent stays connected without being used. */
const AGENT_TTL = 90 * DAY;
/** Two requests at once may both use the same refresh token. After this time, somebody has a copy of it. */
const REFRESH_GRACE = MINUTE;

/** What a program says about itself, and what its id contains. */
interface Client {
  name: string;
  redirects: string[];
}

/** What the user is asked to allow. */
interface Asked {
  client: string;
  name: string;
  redirect: string;
  challenge: string;
  state: string;
}

interface Tokens {
  access: string;
  refresh: string;
}

/** An answer in the form that OAuth has for errors. */
const refusal = (error: string, description = ""): Response => json({ error, ...(description && { error_description: description }) }, 400);

export class Agents {
  private readonly store: Store;
  private readonly name: string;
  private readonly origin: string;

  constructor(store: Store, name: string, origin: string) {
    this.store = store;
    this.name = name;
    this.origin = origin;
  }

  register(routes: Routes, auth: Auth): void {
    const { store, origin } = this;
    const open = (body: unknown) => json(body, 200, { "Cache-Control": "no-store" });
    for (const suffix of ["", AGENT_PATH]) { // clients look in either place
      routes.add(`GET /.well-known/oauth-protected-resource${suffix}`, () =>
        open({ resource: origin + AGENT_PATH, resource_name: this.name, authorization_servers: [origin], bearer_methods_supported: ["header"] }));
    }
    routes.add("GET /.well-known/oauth-authorization-server", () =>
      open({
        issuer: origin,
        authorization_endpoint: `${origin}/connect`,
        token_endpoint: origin + TOKEN_PATH,
        registration_endpoint: origin + REGISTER_PATH,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"],
        code_challenge_methods_supported: ["S256"],
        authorization_response_iss_parameter_supported: true,
      }));
    routes.add(`POST ${REGISTER_PATH}`, registerClient);
    routes.add(`POST ${TOKEN_PATH}`, async (request) => this.token(new URLSearchParams(await readText(request, MAX_BODY))));

    routes.add("GET /api/agents", auth.signedIn(({ user }) =>
      json(store.db.all("SELECT id, name, created_at AS createdAt, used_at AS usedAt FROM agents WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, id", user.id, store.now()))));
    // Ends an agent's access at once.
    routes.add("DELETE /api/agents/:id", auth.signedIn(({ user }, _, { id }) => {
      store.db.all("DELETE FROM agents WHERE id = ? AND user_id = ?", id!, user.id);
      return nothing();
    }));
    // Tells the user who wants to act for them. The query is that of the address where the agent sent them.
    routes.add("GET /api/agents/request", auth.signedIn(({ user }, request) => {
      const asked = this.read(new URL(request.url).searchParams);
      const to = parseRedirect(asked.redirect)!;
      // Where the answer goes says more than a name that anyone can use.
      return json({ name: asked.name, host: to.hostname, local: isLocal(to), deny: this.back(asked, "error", "access_denied"), user: user.name });
    }));
    routes.add("POST /api/agents/request", auth.signedIn(({ user }, request) => {
      const asked = this.read(new URL(request.url).searchParams);
      return json({ redirect: this.back(asked, "code", this.createCode(user.id, asked)) });
    }));
  }

  /** Whose agent sent a request, or an answer that says where to sign in. */
  userOf(request: Request): string | Response {
    const token = bearer(request);
    const row = token ? first<{ user: string }>(this.store.db, "SELECT user_id AS user FROM agents WHERE access_hash = ? AND access_expires_at > ?", hashToken(token), this.store.now()) : undefined;
    if (row) return row.user;
    const challenge = `Bearer resource_metadata="${this.origin}/.well-known/oauth-protected-resource${AGENT_PATH}"${token && ', error="invalid_token"'}`;
    return json({ error: "invalid_token" }, 401, { "WWW-Authenticate": challenge, "Cache-Control": "no-store" });
  }

  /**
   * Reads the address that an agent sent the user to. Its error is for the user
   * to read: without knowing that the redirect is right, it can't go back to the agent.
   */
  private read(query: URLSearchParams): Asked {
    const get = (name: string) => query.get(name) ?? "";
    const client = readClient(get("client_id"));
    const redirect = get("redirect_uri") || onlyRedirect(client);
    if (!client || !allows(client, redirect)) throw new Invalid("it isn't clear who is asking");
    const challenge = get("code_challenge");
    if (get("response_type") !== "code" || get("code_challenge_method") !== "S256" || fromBase64(challenge)?.length !== 32) throw new Invalid("it takes a code challenge with S256");
    if (!this.isHere(get("resource"))) throw new Invalid("it's meant for another server");
    return { client: get("client_id"), name: client.name, redirect, challenge, state: get("state") };
  }

  private back({ redirect, state }: Asked, name: string, value: string): string {
    const url = new URL(redirect);
    url.searchParams.set(name, value);
    url.searchParams.set("iss", this.origin);
    if (state) url.searchParams.set("state", state);
    return url.href;
  }

  private isHere(resource: string): boolean {
    return ["", this.origin, this.origin + AGENT_PATH].includes(resource.replace(/\/$/, ""));
  }

  private token(form: URLSearchParams): Response {
    const get = (name: string) => form.get(name) ?? "";
    if (!this.isHere(get("resource"))) return refusal("invalid_target", `this server has only ${this.origin}${AGENT_PATH}`);
    let tokens: Tokens | undefined;
    if (get("grant_type") === "authorization_code") {
      const redirect = get("redirect_uri") || onlyRedirect(readClient(get("client_id")));
      tokens = this.connect(get("code"), get("client_id"), redirect, get("code_verifier"));
    } else if (get("grant_type") === "refresh_token") tokens = this.refresh(get("refresh_token"), get("client_id"));
    else return refusal("unsupported_grant_type");
    if (!tokens) return refusal("invalid_grant", "it has expired, was used already, or belongs to another client");
    return json({ access_token: tokens.access, token_type: "Bearer", expires_in: ACCESS_TTL / 1000, refresh_token: tokens.refresh });
  }

  /** Returns a code that gets an agent its first tokens, once. */
  private createCode(user: string, { client, name, redirect, challenge }: Asked): string {
    const { db, now } = this.store;
    const { token, hash } = newToken();
    db.all("DELETE FROM agent_codes WHERE expires_at <= ?", now());
    db.all("INSERT INTO agent_codes (hash, user_id, client_hash, name, redirect_uri, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)", hash, user, hashToken(client), name, redirect, challenge, now() + CODE_TTL);
    return token;
  }

  /** Trades a code for tokens, if everything is as it was when the user agreed. A code only gets one try. */
  private connect(code: string, client: string, redirect: string, verifier: string): Tokens | undefined {
    const { db } = this.store;
    return this.store.transaction(() => {
      const now = this.store.now();
      const c = first<{ user_id: string; client_hash: string; name: string; redirect_uri: string; challenge: string; expires_at: number }>(
        db, "DELETE FROM agent_codes WHERE hash = ? RETURNING user_id, client_hash, name, redirect_uri, challenge, expires_at", hashToken(code));
      if (!c || now >= c.expires_at || c.client_hash !== hashToken(client) || c.redirect_uri !== redirect || !sameSecret(toBase64(sha256(verifier)), c.challenge)) return undefined;
      const [access, refresh] = [newToken(), newToken()];
      db.all("DELETE FROM agents WHERE expires_at <= ?", now);
      db.all(
        "INSERT INTO agents (id, user_id, client_hash, name, created_at, used_at, access_hash, access_expires_at, refresh_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        newId(), c.user_id, c.client_hash, c.name, now, now, access.hash, now + ACCESS_TTL, refresh.hash, now + AGENT_TTL,
      );
      return { access: access.token, refresh: refresh.token };
    });
  }

  /** Trades a refresh token for new tokens. Using one a second time disconnects the agent, as then it isn't the only one who has it. */
  private refresh(token: string, client: string): Tokens | undefined {
    const { db } = this.store;
    return this.store.transaction(() => {
      const now = this.store.now();
      const hash = hashToken(token);
      const agent = first<{ id: string; refresh_hash: string; used_at: number }>(
        db, "SELECT id, refresh_hash, used_at FROM agents WHERE (refresh_hash = ? OR previous_hash = ?) AND client_hash = ? AND expires_at > ?", hash, hash, hashToken(client), now);
      if (!agent) return undefined;
      if (agent.refresh_hash !== hash) {
        if (now - agent.used_at > REFRESH_GRACE) db.all("DELETE FROM agents WHERE id = ?", agent.id);
        return undefined;
      }
      const [access, refresh] = [newToken(), newToken()];
      db.all(
        "UPDATE agents SET previous_hash = refresh_hash, refresh_hash = ?, access_hash = ?, access_expires_at = ?, used_at = ?, expires_at = ? WHERE id = ?",
        refresh.hash, access.hash, now + ACCESS_TTL, now, now + AGENT_TTL, agent.id,
      );
      return { access: access.token, refresh: refresh.token };
    });
  }
}

async function registerClient(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await readJson(request, MAX_BODY);
  } catch (err) {
    if (err instanceof Refusal) return refusal("invalid_client_metadata", "the body isn't JSON");
    throw err;
  }
  const redirects = body["redirect_uris"];
  if (!Array.isArray(redirects) || redirects.length === 0 || !redirects.every(parseRedirect)) {
    return refusal("invalid_redirect_uri", "redirect_uris must be https addresses, or http on this computer");
  }
  const name = cleanName(body["client_name"]);
  const id = JSON.stringify({ client_name: name, redirect_uris: redirects });
  if (Buffer.byteLength(id) > MAX_CLIENT) return refusal("invalid_client_metadata", "too long");
  const more = { grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  return json({ client_id: toBase64(id), client_name: name, redirect_uris: redirects, ...more }, 201);
}

/** Reads a client's id. Anyone can make one up. */
function readClient(id: string): Client | undefined {
  const bytes = fromBase64(id);
  if (!bytes || bytes.length > MAX_CLIENT) return undefined;
  try {
    const said: unknown = JSON.parse(bytes.toString());
    if (!isObject(said) || !Array.isArray(said["redirect_uris"])) return undefined;
    return { name: cleanName(said["client_name"]), redirects: said["redirect_uris"].filter((u) => typeof u === "string") };
  } catch {
    return undefined;
  }
}

const onlyRedirect = (client: Client | undefined): string => (client?.redirects.length === 1 ? client.redirects[0]! : "");

/** Makes a name safe to show in a sentence. */
function cleanName(name: unknown): string {
  const letters = [...String(name ?? "").replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}\s]/gu, "").replace(/\s+/g, " ").trim()];
  return (letters.length > 60 ? `${letters.slice(0, 60).join("")}…` : letters.join("")) || "An unnamed program";
}

/** Returns nothing for addresses that a code mustn't go to. */
function parseRedirect(address: unknown): URL | undefined {
  const url = typeof address === "string" ? URL.parse(address) : null;
  if (!url?.host || url.username || url.password || url.hash) return undefined;
  return url.protocol === "https:" || (url.protocol === "http:" && isLocal(url)) ? url : undefined;
}

const isLocal = ({ hostname }: URL): boolean => hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);

function allows(client: Client, redirect: string): boolean {
  const url = parseRedirect(redirect);
  if (!url) return false;
  return client.redirects.some((known) => {
    if (known === redirect) return true;
    const k = parseRedirect(known);
    // Programs on the user's computer listen on whatever port is free.
    return k?.protocol === "http:" && url.protocol === "http:" && k.hostname === url.hostname && k.pathname === url.pathname && k.search === url.search;
  });
}
