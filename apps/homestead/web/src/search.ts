// Finding something on a property by the words that someone types: places,
// things, what's good to know, guides, upkeep, the log, contacts, and manuals
// with what their pages say.
import { linesOf } from "platform/markdown.ts";
import { excerpt, has, lower, marked, wordsOf, type Part } from "platform/search.ts";
import type { Store } from "platform/sync/store.ts";
import { readGuide } from "./guides.ts";
import { isManual, type Page } from "./manuals.ts";
import { byName, inOrder, pathName, wayTo } from "./places.ts";

/** What's found, in the order in which it's shown. */
export const KINDS = ["place", "thing", "fact", "guide", "task", "record", "contact", "manual"] as const;
export type Kind = (typeof KINDS)[number];

export interface Hit {
  /** What it is, and for what's good to know, what it's about. */
  kind: Kind;
  id: string;
  /** What to open. For what's good to know, that's what it's about. */
  open: { kind: "place" | "thing" | "guide" | "task" | "record" | "contact" | "manual"; id: string; page?: number };
  /** Its name, with the words marked. */
  title: Part[];
  /** Where it is or what it's about. */
  where?: string;
  /** For a line of the log: its day, as it's stored. */
  day?: string;
  /** For a page of a manual, counted from 1. */
  page?: number;
  /** After the last page of a manual that's shown: how many more pages have the words. */
  morePages?: number;
  /** What it says around the words, when they aren't all in its name. */
  says?: Part[];
}

export interface Found {
  kind: Kind;
  hits: Hit[];
  /** How many more there are than `hits` has. */
  more: number;
}

/** The most of one kind that's shown. Whoever wants more types another word. */
const MOST = 20;
/** The most pages of one manual, of which a common word may be on every one. */
const MOST_PAGES = 3;

interface Candidate extends Omit<Hit, "title" | "says"> {
  name: string;
  /** What else it says, a piece for each field. */
  rest: string[];
  /** Shows what it says even when the words are in its name. */
  always?: boolean;
}

/**
 * What's on a property that has all of the words, in its name, in what it
 * says, or in the name of where it is or what it's about. Those with the
 * words in their name come first. `pages` has the text of the manuals that were read.
 */
export function search(store: Store, scope: string, query: string, pages: ReadonlyMap<string, readonly Page[]> = new Map(), locale = "en"): Found[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const places = store.all("place", scope);
  const nameOf = (id: string | null): string | undefined => {
    const row = id ? (store.get("thing", id) ?? store.get("place", id)) : undefined;
    return row?.scope === scope ? row.name : undefined;
  };
  const about = (id: string | null) => {
    const where = nameOf(id);
    return where === undefined ? {} : { where };
  };
  const found = new Map<Kind, { hit: Hit; inName: boolean }[]>(KINDS.map((kind) => [kind, []]));
  const look = ({ name, rest, always, ...hit }: Candidate) => {
    const said = rest.filter(Boolean).join(" · ");
    const [lowName, lowSaid] = [lower(name), lower(said)];
    // Where it is counts too: "pump filter" finds the filter of the pump.
    if (!has(`${lowName}\n${lowSaid}\n${lower(hit.where ?? "")}`, words)) return;
    const inName = has(lowName, words);
    const shows = always || words.some((word) => lowSaid.includes(word));
    found.get(hit.kind)!.push({ hit: { ...hit, title: marked(name, words), ...(shows && said && { says: excerpt(said, words) }) }, inName });
  };

  for (const place of byName(places, locale)) {
    const way = wayTo(places, place);
    look({ kind: "place", id: place.id, open: { kind: "place", id: place.id }, name: place.name, rest: [place.note], ...(way.length > 0 && { where: way.map((p) => p.name).join(" › ") }) });
  }
  for (const thing of byName(store.all("thing", scope), locale)) {
    const place = places.find((p) => p.id === thing.place);
    look({ kind: "thing", id: thing.id, open: { kind: "thing", id: thing.id }, name: thing.name, rest: [thing.make, thing.model, thing.serial, thing.note], ...(place && { where: pathName(places, place) }) });
  }
  for (const fact of inOrder(store.all("fact", scope))) {
    const of = fact.about ? (store.get("thing", fact.about) ?? store.get("place", fact.about)) : undefined;
    if (of?.scope !== scope) continue;
    look({ kind: "fact", id: fact.id, open: { kind: of.type, id: of.id }, name: fact.label, rest: [fact.value], always: true, where: of.name });
  }
  for (const guide of byName(store.all("guide", scope), locale)) {
    look({ kind: "guide", id: guide.id, open: { kind: "guide", id: guide.id }, name: guide.name, rest: [guide.occasion, ...linesOf(readGuide(store, guide).blocks)], ...about(guide.about) });
  }
  for (const task of byName(store.all("task", scope), locale)) {
    look({ kind: "task", id: task.id, open: { kind: "task", id: task.id }, name: task.name, rest: [task.note], ...about(task.about) });
  }
  // The latest first, as in the log.
  for (const entry of store.all("record", scope).sort((a, b) => b.day.localeCompare(a.day) || (b.createdAt ?? 0) - (a.createdAt ?? 0))) {
    look({ kind: "record", id: entry.id, open: { kind: "record", id: entry.id }, name: entry.text, rest: [entry.by, entry.note], day: entry.day, ...about(entry.about) });
  }
  for (const contact of byName(store.all("contact", scope), locale)) {
    look({ kind: "contact", id: contact.id, open: { kind: "contact", id: contact.id }, name: contact.name, rest: [contact.role, contact.phone, contact.email, contact.note], ...about(contact.about) });
  }
  for (const manual of byName(store.all("file", scope).filter(isManual), locale)) {
    const open = { kind: "manual", id: manual.id } as const;
    look({ kind: "manual", id: manual.id, open, name: manual.name, rest: [], ...about(manual.about) });
    // A page counts with the manual's name and what it's about: "nibe alarm" finds the page about alarms in Nibe's manual.
    const around = lower(`${manual.name}\n${nameOf(manual.about) ?? ""}`);
    const on = (pages.get(manual.id) ?? []).flatMap((page, i) => (words.some((word) => page.low.includes(word)) && has(`${around}\n${page.low}`, words) ? [{ page, number: i + 1 }] : []));
    for (const { page, number } of on.slice(0, MOST_PAGES)) {
      found.get("manual")!.push({ hit: { kind: "manual", id: manual.id, open: { ...open, page: number }, title: marked(manual.name, words), page: number, says: excerpt(page.text, words) }, inName: false });
    }
    const last = found.get("manual")!.at(-1);
    if (on.length > MOST_PAGES && last) last.hit = { ...last.hit, morePages: on.length - MOST_PAGES };
  }

  return KINDS.flatMap((kind) => {
    const all = found.get(kind)!;
    // Those that are called it first. A manual's pages stay under it.
    const sorted = kind === "manual" ? all : [...all.filter((one) => one.inName), ...all.filter((one) => !one.inName)];
    return sorted.length > 0 ? [{ kind, hits: sorted.slice(0, MOST).map((one) => one.hit), more: Math.max(0, sorted.length - MOST) }] : [];
  });
}
