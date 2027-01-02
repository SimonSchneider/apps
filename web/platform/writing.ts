// What the buttons above a text field do to Markdown (see markdown.ts): make
// the selected words bold, the lines a list, and so on. Each takes the text and
// what's selected in it, and returns them as they are afterwards.
import { readMarkdown } from "./markdown.ts";

/** A text and what's selected in it, as a text field has them. Nothing selected is a cursor. */
export interface Writing {
  text: string;
  start: number;
  end: number;
}

/** What a line starts with: how far in it is, and that it's a heading or an item of a list, maybe with a box. */
const START = /^([ \t]*)(#{1,6}[ \t]+|(?:[-*+•]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\](?:[ \t]+|$))?)?/;
const ITEM = /^([ \t]*)(?:([-*+•])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\](?:[ \t]+|$))?/;

/** Puts text where the selection is, with the cursor after it. */
export function insert({ text, start, end }: Writing, added: string): Writing {
  const at = start + added.length;
  return { text: text.slice(0, start) + added + text.slice(end), start: at, end: at };
}

/** Puts text on a line of its own where the selection is, with the cursor on the line after it. */
export function insertLine(writing: Writing, line: string): Writing {
  const before = writing.text.slice(0, writing.start);
  const after = writing.text.slice(writing.end);
  return insert(writing, `${before && !before.endsWith("\n") ? "\n" : ""}${line}${after.startsWith("\n") ? "" : "\n"}`);
}

/**
 * Puts a mark such as ** on both sides of what's selected, or takes the marks
 * away if they're there. With nothing selected, the cursor ends up between them.
 */
export function mark({ text, start, end }: Writing, sign: string): Writing {
  const n = sign.length;
  // Marks next to a space don't count in Markdown, so spaces at the ends stay outside.
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  if (text.slice(start - n, start) === sign && text.slice(end, end + n) === sign) {
    return { text: text.slice(0, start - n) + text.slice(start, end) + text.slice(end + n), start: start - n, end: end - n };
  }
  const selected = text.slice(start, end);
  if (selected.length >= 2 * n && selected.startsWith(sign) && selected.endsWith(sign)) {
    return { text: text.slice(0, start) + selected.slice(n, -n) + text.slice(end), start, end: end - 2 * n };
  }
  return { text: text.slice(0, start) + sign + selected + sign + text.slice(end), start: start + n, end: end + n };
}

/**
 * Makes the selected lines start with "- ", "- [ ] " or "## ", in place of what
 * they started with. If they all start with it already, it's taken away.
 * Empty lines among others are left alone.
 */
export function startLines({ text, start, end }: Writing, wanted: string): Writing {
  const from = text.lastIndexOf("\n", start - 1) + 1;
  // A selection that ends where a line starts doesn't include that line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const to = text.indexOf("\n", last) < 0 ? text.length : text.indexOf("\n", last);
  const lines = text.slice(from, to).split("\n");
  const ours = lines.filter((line) => lines.length === 1 || line.trim());
  const has = (line: string) => START.exec(line)![2] === wanted;
  const take = ours.length > 0 && ours.every(has);
  const changed = lines.map((line) => {
    if (!ours.includes(line)) return line;
    const [all, indent] = START.exec(line)!;
    return `${indent}${take ? "" : wanted}${line.slice(all.length)}`;
  });
  const out = changed.join("\n");
  const moved = out.length - (to - from);
  // A cursor stays in its words. A selection becomes the lines that changed.
  if (start === end) {
    const at = Math.max(from + (START.exec(changed[0]!)![0].length), start + moved);
    return { text: text.slice(0, from) + out + text.slice(to), start: at, end: at };
  }
  return { text: text.slice(0, from) + out + text.slice(to), start: from, end: from + out.length };
}

/**
 * What Enter does in a list: the next line is an item of the same kind, and
 * Enter on an item with nothing in it ends the list. Undefined where Enter is
 * only a new line.
 */
export function newLine({ text, start, end }: Writing): Writing | undefined {
  if (start !== end) return undefined;
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const to = text.indexOf("\n", start) < 0 ? text.length : text.indexOf("\n", start);
  const line = text.slice(from, to);
  const item = ITEM.exec(line);
  if (!item || start < from + item[0].length) return undefined;
  if (item[0].length === line.length) return { text: text.slice(0, from) + text.slice(to), start: from, end: from };
  const [, indent, bullet, number, after, space, box] = item;
  const next = `\n${indent}${bullet ?? `${Number(number) + 1}${after}`}${space}${box ? "[ ] " : ""}`;
  return insert({ text, start, end }, next);
}

/** A text with one more line at its end: another item of the list that it ends with, or a line apart from what's above. */
export function addLine(text: string, line: string): string {
  const above = text.trimEnd();
  if (!above) return line;
  return `${above}${readMarkdown(above).at(-1)?.kind === "list" ? "\n" : "\n\n"}${line}`;
}

/** A link as it's written, with words that can't end it early. */
export function linkTo(words: string, address: string): string {
  return `[${words.replace(/[[\]\s]+/g, " ").trim() || address}](${address})`;
}
