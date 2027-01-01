// Signs people in through an OpenID Connect provider, with the authorization
// code flow and PKCE. The provider is only needed at that moment.
import { isObject, type Body } from "./http.ts";
import { fromBase64, randomText, sameSecret, sha256, toBase64 } from "./secrets.ts";

const TIMEOUT = 10_000;

export interface Client {
  issuer: string;
  id: string;
  /** Empty for a public client. */
  secret: string;
  /** Where the provider sends people back to. */
  redirect: string;
}

/** What ties the provider's answer to the browser that asked. */
export interface Pending {
  state: string;
  nonce: string;
  verifier: string;
}

export interface Identity {
  issuer: string;
  subject: string;
  /** Empty if the provider has none. */
  name: string;
  email: string;
}

/** The kinds of signatures that are good enough. The others that there are include none at all. */
const SIGNATURES: Record<string, { name: string; hash?: string; namedCurve?: string; saltLength?: number }> = {
  RS256: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
  RS384: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" },
  RS512: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" },
  PS256: { name: "RSA-PSS", hash: "SHA-256", saltLength: 32 },
  ES256: { name: "ECDSA", hash: "SHA-256", namedCurve: "P-256" },
  ES384: { name: "ECDSA", hash: "SHA-384", namedCurve: "P-384" },
  EdDSA: { name: "Ed25519" },
};

interface Metadata {
  authorize: string;
  token: string;
  userInfo: string;
  keys: string;
  /** Kinds of signatures. */
  signatures: string[];
  /** The secret goes in the body instead of a header. */
  secretInBody: boolean;
}

export class Provider {
  private readonly client: Client;
  /** Missing until it's first needed, so that the app can start before the provider does. */
  private known: Promise<Metadata> | undefined;
  private keys: Body[] = [];

  private readonly fetch: typeof fetch;

  constructor(client: Client, reach: typeof fetch = (...request) => fetch(...request)) {
    this.client = client;
    this.fetch = reach;
  }

  private metadata(): Promise<Metadata> {
    this.known ??= this.discover().catch((err) => {
      this.known = undefined; // the next one tries again
      throw err;
    });
    return this.known;
  }

  private async discover(): Promise<Metadata> {
    const { issuer } = this.client;
    const m = await read(await this.fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(TIMEOUT) }));
    if (m["issuer"] !== issuer) throw new Error(`the provider calls itself ${m["issuer"]}, not ${issuer}`);
    const address = (name: string): string => {
      const value = m[name];
      if (typeof value !== "string" || !URL.canParse(value)) throw new Error(`the provider has no ${name}`);
      return value;
    };
    const list = (name: string): unknown[] => (Array.isArray(m[name]) ? m[name] : []);
    const signatures = list("id_token_signing_alg_values_supported").filter((a): a is string => typeof a === "string" && Object.hasOwn(SIGNATURES, a));
    const ways = list("token_endpoint_auth_methods_supported");
    return {
      authorize: address("authorization_endpoint"),
      token: address("token_endpoint"),
      userInfo: typeof m["userinfo_endpoint"] === "string" ? m["userinfo_endpoint"] : "",
      keys: address("jwks_uri"),
      signatures: signatures.length > 0 ? signatures : ["RS256"],
      secretInBody: ways.includes("client_secret_post") && !ways.includes("client_secret_basic"),
    };
  }

  /** Where to send someone to sign in, and what to remember until they're back. */
  async begin(): Promise<{ url: string; pending: Pending }> {
    const { authorize } = await this.metadata();
    const pending = { state: randomText(), nonce: randomText(), verifier: randomText() + randomText() };
    const url = new URL(authorize);
    const query = {
      client_id: this.client.id,
      response_type: "code",
      scope: "openid profile email",
      redirect_uri: this.client.redirect,
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: toBase64(sha256(pending.verifier)),
      code_challenge_method: "S256",
    };
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return { url: url.href, pending };
  }

  /** Trades the code for who they are, and throws unless the provider vouches for that. */
  async finish(code: string, { nonce, verifier }: Pending): Promise<Identity> {
    const metadata = await this.metadata();
    const { id, secret, redirect } = this.client;
    const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
    const headers: Record<string, string> = { Accept: "application/json" };
    if (secret && !metadata.secretInBody) headers["Authorization"] = `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}`;
    else {
      form.set("client_id", id);
      if (secret) form.set("client_secret", secret);
    }
    const tokens = await read(await this.fetch(metadata.token, { method: "POST", body: form, headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }));
    if (typeof tokens["id_token"] !== "string") throw new Error("the provider sent no id_token");
    const claims = await this.check(tokens["id_token"], metadata);
    if (typeof claims["nonce"] !== "string" || !sameSecret(claims["nonce"], nonce)) throw new Error("it's for another login");
    const subject = claims["sub"] as string;

    let profile = claims;
    if (!nameIn(profile)) {
      // Many providers only say that when asked.
      if (!metadata.userInfo || typeof tokens["access_token"] !== "string") throw new Error("the provider doesn't say who it is");
      const info = await read(await this.fetch(metadata.userInfo, { headers: { Authorization: `Bearer ${tokens["access_token"]}` }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) }));
      if (info["sub"] !== subject) throw new Error("the profile is about someone else");
      profile = { ...claims, ...info };
    }
    return { issuer: this.client.issuer, subject, name: nameIn(profile), email: textOf(profile["email"]) };
  }

  /** Returns what an id_token says, if it's from the provider, for us, and still valid. */
  private async check(token: string, metadata: Metadata): Promise<Body> {
    const [head, body, signature, ...rest] = token.split(".");
    const header = part(head);
    const claims = part(body);
    const bytes = new Uint8Array(fromBase64(signature) ?? []);
    if (!header || !claims || bytes.length === 0 || rest.length > 0) throw new Error("the id_token isn't one");
    const alg = textOf(header["alg"]);
    if (!metadata.signatures.includes(alg)) throw new Error(`the id_token is signed with ${alg || "nothing"}`);
    const signed = new TextEncoder().encode(`${head}.${body}`);
    const by = async () => {
      for (const key of this.keys) {
        if (key["use"] !== undefined && key["use"] !== "sig") continue;
        if (header["kid"] !== undefined && key["kid"] !== undefined && key["kid"] !== header["kid"]) continue;
        if (await isSignedBy(key, alg, signed, bytes)) return true;
      }
      return false;
    };
    if (!(await by())) {
      const { keys } = await read(await this.fetch(metadata.keys, { signal: AbortSignal.timeout(TIMEOUT) })); // they change now and then
      this.keys = Array.isArray(keys) ? keys.filter(isObject) : [];
      if (!(await by())) throw new Error("the id_token isn't signed by the provider");
    }
    const now = Date.now() / 1000;
    if (claims["iss"] !== this.client.issuer) throw new Error(`the id_token is from ${claims["iss"]}`);
    if (![claims["aud"]].flat().includes(this.client.id)) throw new Error("the id_token is for another app");
    if (typeof claims["exp"] !== "number" || claims["exp"] <= now) throw new Error("the id_token has expired");
    if (typeof claims["nbf"] === "number" && claims["nbf"] > now + 300) throw new Error("the id_token isn't valid yet");
    if (!textOf(claims["sub"])) throw new Error("the id_token is about nobody");
    return claims;
  }
}

async function isSignedBy({ kty, n, e, crv, x, y }: Body, alg: string, signed: Uint8Array<ArrayBuffer>, signature: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const algorithm = SIGNATURES[alg]!;
  try {
    const key = await crypto.subtle.importKey("jwk", { kty, n, e, crv, x, y } as JsonWebKey, algorithm, false, ["verify"]);
    return await crypto.subtle.verify(algorithm, key, signature, signed);
  } catch {
    return false; // the key is of another kind
  }
}

async function read(res: Response): Promise<Body> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(res.url || "http://provider").pathname} answered ${res.status}: ${text.slice(0, 200)}`);
  const body: unknown = JSON.parse(text);
  if (!isObject(body)) throw new Error("the provider's answer isn't an object");
  return body;
}

function part(text: string | undefined): Body | undefined {
  try {
    const value: unknown = JSON.parse(fromBase64(text)?.toString() ?? "");
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
const nameIn = (claims: Body): string => ["name", "preferred_username", "email"].map((n) => textOf(claims[n]).trim()).find(Boolean) ?? "";
