// Guides, which say how something is done. A guide is a text that people write
// in Markdown (platform/markdown.ts): sections, lists, photos, links to what's
// on the property, and boxes to tick.
//
// Which boxes are ticked isn't in the text. It's the round of doing the guide
// that's under way, with a `tick` for each, so that ticking never changes what
// someone else is writing.
import { today } from "platform/days.ts";
import { hash } from "platform/hash.ts";
import { inlineOf, itemsOf, plainText, readMarkdown, type Block } from "platform/markdown.ts";
import { byPosition } from "platform/order.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { addLine, linkTo } from "platform/writing.ts";
import { maxLength } from "./schema.ts";

/** What reading a guide takes, which the server has too. */
export type Reads = Pick<Store, "all" | "get">;

export type Guide = Row<"guide">;
export type Step = Row<"step">;
export type Tick = Row<"tick">;
export type Contact = Row<"contact">;

/**
 * What a guide's text can link to, by its id: [the pump](thing:<id>). A photo
 * is ![what it shows](file:<id>), of a `file` that's about the guide, and a
 * link to a `file` that's a manual opens it: [the manual](file:<id>).
 */
export const LINKED = ["place", "thing", "guide", "contact"] as const;
export type Linked = (typeof LINKED)[number];

export const addressOf = (kind: Linked | "file", id: string): string => `${kind}:${id}`;

/** What an address in a guide's text leads to, if that's something in the app. */
export function readAddress(address: string): { kind: Linked | "file"; id: string } | undefined {
  const [kind = "", id, more] = address.split(":");
  return id && more === undefined && (kind === "file" || (LINKED as readonly string[]).includes(kind)) ? { kind: kind as Linked | "file", id } : undefined;
}

const read = new Map<string, Block[]>();

/** What a text says. They're kept, as a list of guides asks for each one's every time it's shown. */
export function blocksOf(text: string): Block[] {
  let blocks = read.get(text);
  if (!blocks) {
    if (read.size >= 200) read.clear();
    read.set(text, (blocks = readMarkdown(text)));
  }
  return blocks;
}

/**
 * What each box of a text is known by, in the order in which they're written:
 * the words next to it, whether they're bold or a link or not. So a tick stays
 * with its line when lines move or others are written, and a line that says
 * something else isn't ticked. Of two that say the same, the second is "… #2".
 */
export function boxesOf(blocks: readonly Block[]): string[] {
  const seen = new Map<string, number>();
  return itemsOf(blocks)
    .filter((item) => item.task !== undefined)
    .map((item) => {
      const words = plainText(item.children).replace(/\s+/g, " ").trim().toLowerCase().slice(0, 200);
      const n = (seen.get(words) ?? 0) + 1;
      seen.set(words, n);
      return n === 1 ? words : `${words} #${n}`;
    });
}

/** Never change this: the ticks that are there depend on it. */
export const tickId = (guide: string, box: string): string => `${guide}-t-${hash(box)}`;

export const isTicked = (tick: Pick<Tick, "doneAt"> | undefined): boolean => !!tick && tick.doneAt !== null;

// Before guides had a text, a guide was its steps. One that nobody has changed
// since is still that, and is shown as the text that its steps make.

/** A step without a position is from a device that didn't say, and comes first. */
const placed = (step: Step) => ({ id: step.id, position: step.position ?? 0 });

/** A guide's steps, in the order to do them. */
export function stepsOf(steps: readonly Step[], guide: string): Step[] {
  return steps.filter((step) => step.guide === guide).toSorted((a, b) => byPosition(placed(a), placed(b)));
}

/** The steps of a guide that has no text, if it has any. */
function oldSteps(store: Reads, guide: Guide): Step[] | undefined {
  if (guide.text.trim()) return undefined;
  const steps = stepsOf(store.all("step", guide.scope), guide.id);
  return steps.length > 0 ? steps : undefined;
}

/** More of the step above, which mustn't read as a list or a heading of its own. */
const moreOfStep = (line: string): string => line.replace(/^(?=[-*+#])/, "\\").replace(/^(\d{1,9})(?=[.)])/, "$1\\");

/** Steps as a text: a box each, with a link to what the step led to. */
export function textFrom(steps: readonly Step[], link: (id: string) => string | undefined): string {
  return steps
    .map((step) => {
      const [first = "", ...more] = step.text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line);
      const leadsTo = step.about ? link(step.about) : undefined;
      return [`- [ ] ${first}`, ...more.map(moreOfStep), ...(leadsTo ? [leadsTo] : [])].join("\n  ");
    })
    .join("\n")
    .slice(0, maxLength.guide.text);
}

/** A link to a place or a thing as it's written in a text, if it's there. */
function linkIn(store: Reads, scope: string): (id: string) => string | undefined {
  return (id) => {
    for (const kind of ["place", "thing"] as const) {
      const found = store.get(kind, id);
      if (found?.scope === scope) return linkTo(found.name, addressOf(kind, id));
    }
    return undefined;
  };
}

/** A guide as it's read: what it says, and which of its boxes are ticked. */
export interface Reading {
  text: string;
  blocks: Block[];
  /** In the order in which they're written. */
  boxes: { key: string; done: boolean }[];
}

export function readGuide(store: Reads, guide: Guide): Reading {
  const old = oldSteps(store, guide);
  const text = old ? textFrom(old, linkIn(store, guide.scope)) : guide.text;
  const blocks = blocksOf(text);
  // Steps make a box each, in their order.
  const done = (key: string, i: number) => (old ? old[i]?.doneAt != null : isTicked(store.get("tick", tickId(guide.id, key))));
  return { text, blocks, boxes: boxesOf(blocks).map((key, i) => ({ key, done: done(key, i) })) };
}

/**
 * Gives a guide that's still its steps a text, with what's ticked, and takes
 * the steps away. Whatever changes a guide does this first. Returns the guide
 * as it is then.
 */
export function withText(store: Store, guide: Guide): Guide {
  const old = oldSteps(store, guide);
  if (!old) return guide;
  const { text, boxes } = readGuide(store, guide);
  store.batch(() => {
    store.update(guide, { text });
    boxes.forEach(({ key, done }, i) => {
      if (done) store.put("tick", tickId(guide.id, key), guide.scope, { guide: guide.id, item: key, doneAt: old[i]!.doneAt });
    });
    old.forEach((step) => store.remove(step));
  });
  return store.get("guide", guide.id)!;
}

/** Says that a box is ticked in this round, or that it isn't. */
export function setTick(store: Store, guide: Guide, box: string, done: boolean, now = Date.now()): void {
  const { id, scope } = withText(store, guide);
  const tick = store.get("tick", tickId(id, box));
  if (isTicked(tick) === done) return;
  if (done) store.put("tick", tickId(id, box), scope, { guide: id, item: box, doneAt: now });
  else store.update(tick!, { doneAt: null });
}

/** The day of the first tick of the round that's under way, or undefined if nothing is ticked. */
export function began(store: Store, guide: Guide): string | undefined {
  const times = store.all("tick", guide.scope).flatMap((tick) => (tick.guide === guide.id && tick.doneAt !== null ? [tick.doneAt] : []));
  return times.length > 0 ? today(new Date(Math.min(...times))) : undefined;
}

/** Ends the round, so that the next one starts with nothing ticked. Returns a way to take that back. */
export function startOver(store: Store, guide: Guide): () => void {
  const { id, scope } = withText(store, guide);
  // Also those of lines that aren't there any more, which would be ticked if they came back.
  const done = store.all("tick", scope).filter((tick) => tick.guide === id && isTicked(tick));
  store.batch(() => done.forEach((tick) => store.update(tick, { doneAt: null })));
  return () =>
    store.batch(() => {
      for (const { id, doneAt } of done) {
        const tick = store.get("tick", id);
        if (tick && !isTicked(tick)) store.update(tick, { doneAt });
      }
    });
}

/** Adds a box at the end of the text: the quick way to write down what to do. False if there's no room for it. */
export function addBox(store: Store, guide: Guide, words: string): boolean {
  const from = withText(store, guide);
  const text = addLine(from.text, `- [ ] ${words.replace(/\s+/g, " ").trim()}`);
  if (text.length > maxLength.guide.text) return false;
  store.update(from, { text });
  return true;
}

/** The photos that a text shows, by the ids of their files. */
export function photosIn(text: string): string[] {
  return inlineOf(blocksOf(text)).flatMap((part) => {
    const to = part.kind === "image" ? readAddress(part.src) : undefined;
    return to?.kind === "file" ? [to.id] : [];
  });
}

/**
 * Saves what someone wrote, from the guide as it was when they began, so that
 * what others wrote meanwhile is merged with it. The photos that they took out
 * of the text go with that, and so do those in `added`, which they put in and
 * took out again while writing.
 */
export function saveText(store: Store, from: Guide, text: string, added: readonly string[] = []): void {
  const left = new Set(photosIn(text));
  const gone = new Set([...photosIn(from.text), ...added].filter((id) => !left.has(id)));
  store.batch(() => {
    if (text !== from.text) store.update(from, { text });
    for (const id of gone) {
      const file = store.get("file", id);
      if (file?.about === from.id) store.remove(file);
    }
  });
}

/** Whether a guide's text links to this. */
export const mentions = (guide: Guide, id: string): boolean => guide.text.includes(`:${id})`);

/** A guide and what's only there for it, which is deleted and brought back with it. */
export function withItsOwn(store: Store, guide: Guide): (Guide | Step | Tick | Row<"file">)[] {
  const { id, scope } = guide;
  return [...store.all("step", scope).filter((s) => s.guide === id), ...store.all("tick", scope).filter((t) => t.guide === id), ...store.all("file", scope).filter((f) => f.about === id), guide];
}

/** The occasions that guides are for, each once, as first written. "winter" and "Winter " are one. */
export function occasionsOf(guides: readonly Guide[], language: string): string[] {
  const found = new Map<string, string>();
  for (const { occasion } of guides) {
    const name = occasion.trim();
    if (name && !found.has(occasionKey(name))) found.set(occasionKey(name), name);
  }
  return [...found.values()].sort(new Intl.Collator(language, { sensitivity: "base" }).compare);
}

export const occasionKey = (occasion: string): string => occasion.trim().toLocaleLowerCase();
