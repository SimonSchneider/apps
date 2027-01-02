// Some sites describe their recipes in the attributes of the page's visible
// elements, as microdata: itemscope, itemtype and itemprop.
import type { Hidden, Tag } from "../../../../server/markup.ts";

/** An item in the form that it'd have in JSON-LD. */
export type Item = Record<string, unknown>;

// Deeper pages than this aren't written for people. Browsers have a limit too.
const MAX_DEPTH = 512;

interface Element {
  name: string;
  /** Where its content starts. */
  start: number;
  /** What it says about the item around it. */
  props: string[];
  /** That item. */
  of: Item | undefined;
  /** The item that it is itself, if any. */
  item: Item | undefined;
}

export function microdata(page: string, all: (Tag | Hidden)[]): Item[] {
  const items: Item[] = [];
  const open: Element[] = [];
  const names = new Map<string, number>(); // how many of each are open
  const hidden = all.filter((m): m is Hidden => "text" in m);
  let budget = 4 * page.length; // nested properties repeat each other's text

  /** Closes the innermost element, whose content ends here. */
  const end = (at: number) => {
    const e = open.pop()!;
    names.set(e.name, names.get(e.name)! - 1);
    let inner = "";
    if ((e.item || e.props.length > 0) && at - e.start <= budget) {
      budget -= at - e.start;
      // Line breaks in the source mean nothing. Those in the text are tags.
      inner = visible(page, hidden, e.start, at).replace(/\s+/g, " ");
    }
    if (!e.item) set(e.of!, e.props, inner);
    else if (!("text" in e.item || "name" in e.item || "itemListElement" in e.item)) set(e.item, ["text"], inner); // such as a step with nothing but its text
  };

  for (const tag of all) {
    if ("text" in tag) continue;
    if (tag.closing) {
      if (names.get(tag.name)) while (open.at(-1)!.name !== tag.name) end(tag.start);
      if (names.get(tag.name)) end(tag.start);
      continue;
    }
    const around = open.at(-1);
    const e: Element = { name: tag.name, start: tag.end, props: [], of: around?.item ?? around?.of, item: undefined };
    if (e.of) e.props = words(tag.attributes.get("itemprop"));
    if (tag.attributes.has("itemscope")) {
      e.item = {};
      for (const type of words(tag.attributes.get("itemtype"))) set(e.item, ["@type"], type);
      if (e.props.length > 0) set(e.of!, e.props, e.item);
      else items.push(e.item);
    } else {
      e.props = e.props.filter((prop) => {
        const value = valueOf(prop, tag.attributes);
        if (value) set(e.of!, [prop], value);
        return !value;
      });
    }
    if (tag.empty) continue;
    if (open.length === MAX_DEPTH) break;
    open.push(e);
    names.set(e.name, (names.get(e.name) ?? 0) + 1);
  }
  while (open.length > 0) end(page.length);
  return items;
}

const words = (text = ""): string[] => text.split(/\s+/).filter(Boolean);

/** A part of the page without what's hidden in it. */
function visible(page: string, hidden: Hidden[], from: number, to: number): string {
  let [low, high] = [0, hidden.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (hidden[middle]!.start < from) low = middle + 1;
    else high = middle;
  }
  let out = "";
  for (; low < hidden.length && hidden[low]!.start < to; low++) {
    out += `${page.slice(from, hidden[low]!.start)} `;
    from = hidden[low]!.end;
  }
  return out + page.slice(from, to);
}

/** A property's value in the element's attributes, if it's there rather than in the content. */
function valueOf(prop: string, attributes: Map<string, string>): string | undefined {
  const names = ["image", "url", "contentUrl"].includes(prop) ? ["content", "src", "href"] : ["content", "datetime"];
  return names.map((name) => attributes.get(name)).find(Boolean);
}

/** Gives an item one more value of each property. Only several are a list. */
function set(item: Item, props: string[], value: unknown): void {
  if (value === "") return;
  for (const prop of props) {
    const old = Object.hasOwn(item, prop) ? item[prop] : undefined;
    if (old === undefined) Object.defineProperty(item, prop, { value, enumerable: true, writable: true, configurable: true });
    else if (Array.isArray(old)) old.push(value);
    else item[prop] = [old, value];
  }
}
