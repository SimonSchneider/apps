// Which of an app's languages someone reads: the one that they chose in the
// web app, which says so in a cookie, or else the first of their browser's that
// the app has.
import { cookieOf } from "./http.ts";

/** Undefined if they want none of them. "sv-SE" is "sv". */
export function languageOf(request: Request, app: string, has: readonly string[]): string | undefined {
  const wanted = (request.headers.get("Accept-Language") ?? "")
    .split(",")
    .map((part) => {
      const [tag = "", ...more] = part.trim().split(";");
      const q = more.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((found) => found !== undefined);
      return { tag, q: q === undefined ? 1 : Number(q) };
    })
    .filter(({ q }) => q > 0)
    // The order they're in decides between those that are wanted as much.
    .sort((a, b) => b.q - a.q)
    .map(({ tag }) => tag);
  for (const tag of [cookieOf(request, `${app}_language`) ?? "", ...wanted]) {
    const language = tag.toLowerCase().split("-")[0]!;
    if (has.includes(language)) return language;
  }
  return undefined;
}
