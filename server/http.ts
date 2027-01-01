// Requests and answers, as the web platform has them, wherever the server runs.
import { Invalid, Refusal } from "./errors.ts";

const MAX_BODY = 8 << 20;

export type Params = Record<string, string>;
export type Handler = (request: Request, params: Params) => Response | Promise<Response>;

interface Route {
  method: string;
  pattern: string[];
  handler: Handler;
}

/** Finds who answers a request: "GET /api/scopes/:scope/sharing". */
export class Routes {
  private readonly routes: Route[] = [];

  add(route: string, handler: Handler): void {
    const [method, path] = route.split(" ") as [string, string];
    this.routes.push({ method, pattern: path.split("/"), handler });
  }

  find(method: string, path: string): { handler: Handler; params: Params } | undefined {
    const parts = path.split("/");
    for (const { method: wanted, pattern, handler } of this.routes) {
      if (wanted !== method && !(wanted === "GET" && method === "HEAD") && wanted !== "*") continue;
      if (pattern.length !== parts.length) continue;
      const params: Params = {};
      const fits = pattern.every((p, i) => {
        if (!p.startsWith(":")) return p === parts[i];
        const value = decoded(parts[i]!);
        if (value) params[p.slice(1)] = value;
        return !!value;
      });
      if (fits) return { handler, params };
    }
    return undefined;
  }
}

function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(`${JSON.stringify(body)}\n`, { status, headers: { "Content-Type": "application/json", ...headers } });
}

export const nothing = (): Response => new Response(null, { status: 204 });

/** Answers with an error: what it says, if that's for whoever asked. */
export function failure(err: unknown): Response {
  if (err instanceof Refusal) return json({ error: err.message }, err.status);
  console.error("request failed", err);
  return json({ error: "internal error" }, 500);
}

/** Reads a body up to this many bytes, and says whether there was more. */
export async function readBytes({ body }: Request | Response, max: number): Promise<{ data: Uint8Array<ArrayBuffer>; more: boolean }> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (body ?? []) as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > max) break; // which also ends the connection
  }
  return { data: new Uint8Array(Buffer.concat(chunks, Math.min(size, max))), more: size > max };
}

/** Reads a request's body, up to this many bytes. */
export async function readText(request: Request, max = MAX_BODY): Promise<string> {
  const { data, more } = await readBytes(request, max);
  if (more) throw new Refusal(413, "too large");
  return new TextDecoder().decode(data);
}

export type Body = Record<string, unknown>;

export const isObject = (value: unknown): value is Body => typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads a body that has to be a JSON object. */
export async function readJson(request: Request, max?: number): Promise<Body> {
  const text = await readText(request, max);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Invalid("the body isn't JSON");
  }
  if (!isObject(body)) throw new Invalid("the body isn't an object");
  return body;
}

/** A text in a body, or "" if there's none. */
export function textIn(body: Body, name: string): string {
  const value = Object.hasOwn(body, name) ? body[name] : undefined;
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Invalid(`${name} isn't text`);
  return value;
}

export function cookieOf(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** The token of a program, or "" if it sent none. */
export const bearer = (request: Request): string => /^bearer +(.*)$/i.exec(request.headers.get("Authorization") ?? "")?.[1]?.trim() ?? "";

/**
 * Whether another website is behind a request that may change something. Newer
 * browsers say so, and older ones at least say where it's from. Programs that
 * aren't browsers say neither, and don't act for anybody else.
 */
export function isForged(request: Request, origin: string): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  const from = request.headers.get("Origin");
  if (from === origin) return false;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site) return site !== "same-origin" && site !== "none";
  return !!from && URL.parse(from)?.host !== new URL(request.url).host;
}
