import { createHash, createSign, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
/** A key that the provider doesn't tell anyone about. */
export const otherKey: KeyObject = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;

export const clientId = "test";
export const clientSecret = "s3cret";

const base64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The only program that a provider knows. */
interface Client {
  id: string;
  secret: string;
}

const loginPage = (asked: URLSearchParams): string => `<!doctype html>
<meta name="viewport" content="width=device-width"><title>Development login</title>
<h1>Development login</h1>
<form>${[...asked].map(([name, value]) => `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`).join("")}
<label>Name <input name="user" autofocus required></label> <button>Sign in</button></form>`;

const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** What the provider answers about one login. Tests change it to have it lie. */
export interface Answer {
  claims: Record<string, unknown>;
  header: Record<string, unknown>;
  key: KeyObject;
  /** Overrides the signature. */
  signature?: string;
  userInfo: Record<string, unknown>;
}

// Not "localhost", which is two addresses where there is IPv6. The system
// hands out a port per address, so another process, such as another test
// file's server, can get the same number on the other one. A server that
// looks up "localhost" may then reach that process instead of the provider.
const ADDRESS = "127.0.0.1";

/** An OpenID Connect provider that lets in anyone, as `?user=` of its address, or it asks who they are. Never expose it. */
export class Provider {
  readonly url: string;
  /** Changes the answers about someone, by their name in small letters. */
  readonly lies = new Map<string, (answer: Answer) => void>();
  #server: Server;
  #client: Client;
  #codes = new Map<string, { user: string; nonce: string; challenge: string; redirect: string }>();
  #userInfo = new Map<string, Record<string, unknown>>();

  private constructor(server: Server, client: Client) {
    this.#server = server;
    this.#client = client;
    this.url = `http://${ADDRESS}:${(server.address() as AddressInfo).port}`;
  }

  static async start({ port = 0, ...client }: Partial<Client> & { port?: number } = {}): Promise<Provider> {
    let provider: Provider;
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const { status, headers, body } = provider.#answer(new URL(req.url!, provider.url), req.headers.authorization ?? "", new URLSearchParams(Buffer.concat(chunks).toString()));
        res.writeHead(status, headers).end(body);
      });
    });
    await new Promise<void>((ready) => server.listen(port, ADDRESS, ready));
    provider = new Provider(server, { id: clientId, secret: clientSecret, ...client });
    return provider;
  }

  stop(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  #answer(url: URL, authorization: string, form: URLSearchParams): { status: number; headers: Record<string, string>; body: string } {
    const json = (body: unknown, status = 200) => ({ status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const q = url.searchParams;
    switch (url.pathname) {
      case "/.well-known/openid-configuration":
        return json({
          issuer: this.url,
          authorization_endpoint: `${this.url}/authorize`,
          token_endpoint: `${this.url}/token`,
          userinfo_endpoint: `${this.url}/userinfo`,
          jwks_uri: `${this.url}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
        });
      case "/jwks":
        return json({ keys: [{ ...publicKey.export({ format: "jwk" }), alg: "RS256", use: "sig", kid: "test" }] });
      case "/authorize": {
        const user = q.get("user");
        if (q.get("client_id") !== this.#client.id || q.get("code_challenge_method") !== "S256" || q.get("response_type") !== "code") return json("bad request", 400);
        if (!user) return { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" }, body: loginPage(q) };
        const code = randomUUID();
        const redirect = q.get("redirect_uri")!;
        this.#codes.set(code, { user, nonce: q.get("nonce")!, challenge: q.get("code_challenge")!, redirect });
        return { status: 302, headers: { Location: `${redirect}?${new URLSearchParams({ code, state: q.get("state")! })}` }, body: "" };
      }
      case "/token": {
        const [id, secret] = authorization.startsWith("Basic ") ? Buffer.from(authorization.slice(6), "base64").toString().split(":") : [form.get("client_id"), form.get("client_secret")];
        const grant = this.#codes.get(form.get("code") ?? "");
        this.#codes.delete(form.get("code") ?? "");
        const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
        if (id !== this.#client.id || secret !== this.#client.secret || !grant || challenge !== grant.challenge || form.get("redirect_uri") !== grant.redirect) return json({ error: "invalid_grant" }, 400);
        const now = Math.floor(Date.now() / 1000);
        const name = grant.user.toLowerCase();
        const profile = { sub: `sub-${name}`, name: grant.user, email: `${name}@example.com` };
        const answer: Answer = {
          claims: { iss: this.url, aud: this.#client.id, nonce: grant.nonce, iat: now, exp: now + 3600, ...profile },
          header: { alg: "RS256", kid: "test", typ: "JWT" },
          key: privateKey,
          userInfo: profile,
        };
        this.lies.get(name)?.(answer);
        const input = `${base64(answer.header)}.${base64(answer.claims)}`;
        const access = randomUUID();
        this.#userInfo.set(access, answer.userInfo);
        const signature = answer.signature ?? createSign("sha256").update(input).sign(answer.key, "base64url");
        return json({ access_token: access, token_type: "Bearer", expires_in: 3600, id_token: `${input}.${signature}` });
      }
      case "/userinfo": {
        const info = this.#userInfo.get(authorization.replace("Bearer ", ""));
        return info ? json(info) : json("bad token", 401);
      }
    }
    return json("not found", 404);
  }
}
