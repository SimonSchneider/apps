// The same as fetchFromWorker, for Node, Bun and Deno. It looks up the name by
// itself and connects to just the address that it checked, as a name can lead
// to a private one, or to another one the next time.
import { lookup } from "node:dns/promises";
import { request as http, type IncomingMessage } from "node:http";
import { request as https } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { isPublic, portOf, type FetchPublic } from "./outside.ts";

export const fetchPublic: FetchPublic = async (url, headers, signal) => {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const port = portOf(url);
  const found = await lookup(host, { all: true });
  signal.throwIfAborted();
  const to = found.find(({ address }) => isPublic(address));
  if (!to) throw new Error(`${host} isn't public`);
  const res = await new Promise<IncomingMessage>((answered, failed) => {
    const options = { host: to.address, family: to.family, port, path: url.pathname + url.search, headers: { ...headers, Host: url.host, "Accept-Encoding": "gzip" }, signal, agent: false as const };
    const secure = { ...options, ...(!isIP(host) && { servername: host }) };
    const req = url.protocol === "https:" ? https(secure, answered) : http(options, answered);
    req.once("error", failed).end();
  });
  const answer = new Headers();
  for (const name of ["content-type", "location"]) if (res.headers[name]) answer.set(name, String(res.headers[name]));
  const status = res.statusCode ?? 0;
  const body = res.headers["content-encoding"] === "gzip" ? res.pipe(createGunzip()) : res;
  res.once("error", (err) => body.destroy(err));
  return new Response([204, 205, 304].includes(status) ? null : (Readable.toWeb(body) as ReadableStream), { status, headers: answer });
};
