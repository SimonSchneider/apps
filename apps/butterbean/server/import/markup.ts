// Reads the tags of a page that may hold anything. However odd a page is, this
// goes over it once: pages come from strangers, and everyone waits meanwhile.
import { decode } from "../../web/src/recipes/html.ts";

export interface Tag {
  /** In lower case. */
  name: string;
  closing: boolean;
  attributes: Map<string, string>;
  /** It has no content, and is never closed. */
  empty: boolean;
  start: number;
  end: number;
}

/** What people don't see: comments, scripts and the like, with what's in them. */
export interface Hidden {
  /** The tag that starts it, unless it's a comment. */
  tag?: Tag;
  /** What's between its tags. */
  text: string;
  start: number;
  end: number;
}

// Elements without content.
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
// Elements whose content isn't markup.
const RAW = new Set(["script", "style", "textarea", "title"]);

const isSpace = (c: string) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";

/** Everything between < and > on a page, in order. What isn't closed goes on to the end of the page, as in browsers. */
export function* markup(page: string): Generator<Tag | Hidden> {
  let at = 0;
  while ((at = page.indexOf("<", at)) >= 0) {
    if (page.startsWith("<!--", at)) {
      const end = page.indexOf("-->", at + 4);
      const hidden = { text: page.slice(at + 4, end < 0 ? undefined : end), start: at, end: end < 0 ? page.length : end + 3 };
      yield hidden;
      at = hidden.end;
      continue;
    }
    const closing = page[at + 1] === "/";
    if (!/[a-z]/i.test(page[at + (closing ? 2 : 1)] ?? "")) {
      at++;
      continue;
    }
    const tag = readTag(page, at, closing);
    if (!tag) return;
    at = tag.end;
    if (closing || !RAW.has(tag.name)) {
      yield tag;
      continue;
    }
    const closer = new RegExp(`</${tag.name}[\\s/>]`, "gi");
    closer.lastIndex = at;
    const close = closer.exec(page);
    const last = close && readTag(page, close.index, true);
    yield { tag, text: page.slice(at, close?.index), start: tag.start, end: last ? last.end : page.length };
    at = last ? last.end : page.length;
  }
}

/** Reads the tag that starts here, or returns nothing if the page ends in it. */
function readTag(page: string, start: number, closing: boolean): Tag | undefined {
  let at = start + (closing ? 2 : 1);
  /** Goes on to one of these, or to a space. */
  const until = (stops: string): string => {
    const from = at;
    while (at < page.length && !isSpace(page[at]!) && !stops.includes(page[at]!)) at++;
    return page.slice(from, at);
  };
  const skip = () => {
    while (at < page.length && isSpace(page[at]!)) at++;
  };
  const name = until("/>").toLowerCase();
  const attributes = new Map<string, string>();
  for (;;) {
    while (at < page.length && (isSpace(page[at]!) || page[at] === "/")) at++;
    if (at >= page.length) return undefined;
    if (page[at] === ">") break;
    const from = at++; // a name can start with "="
    until("/>=");
    const attribute = page.slice(from, at).toLowerCase();
    skip();
    let value = "";
    if (page[at] === "=") {
      at++;
      skip();
      const quote = page[at];
      if (quote === '"' || quote === "'") {
        const end = page.indexOf(quote, at + 1);
        if (end < 0) return undefined;
        value = page.slice(at + 1, end);
        at = end + 1;
      } else value = until(">");
    }
    if (!attributes.has(attribute)) attributes.set(attribute, decode(value));
  }
  return { name, closing, attributes, empty: VOID.has(name) || page[at - 1] === "/", start, end: at + 1 };
}
