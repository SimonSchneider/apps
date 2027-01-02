// Finding what has every word that someone typed, and showing where.
// Upper and lower case are the same, and a word may be part of a longer one.

/** The words that someone looks for, in lower case. */
export function wordsOf(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

/** How a text is looked in: `has(lower(text), words)`. Keep it for a text that's looked in at every key. */
export const lower = (text: string): string => text.toLowerCase();

/** Whether a text in lower case has all of the words. Without words, nothing does. */
export const has = (text: string, words: readonly string[]): boolean => words.length > 0 && words.every((word) => text.includes(word));

/** A piece of a text. */
export interface Part {
  text: string;
  /** Whether it's one of the words that were looked for. */
  found: boolean;
}

/** Where the words are in a text, as pieces that don't overlap, in order. */
function places(text: string, words: readonly string[]): [start: number, end: number][] {
  const all: [number, number][] = [];
  for (const word of words) {
    if (!word) continue;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) all.push([at, at + word.length]);
  }
  all.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of all) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** A text with the words that were looked for marked in it. */
export function marked(text: string, words: readonly string[]): Part[] {
  const low = lower(text);
  // A few letters are longer in lower case. Then nothing is marked, rather than the wrong letters.
  const found = low.length === text.length ? places(low, words) : [];
  const parts: Part[] = [];
  let at = 0;
  for (const [start, end] of found) {
    if (start > at) parts.push({ text: text.slice(at, start), found: false });
    parts.push({ text: text.slice(start, end), found: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), found: false });
  return parts;
}

/**
 * A few lines' worth of a long text, around the first of the words in it, with
 * the words marked. It starts and ends between words, and says with … that
 * there's more.
 */
export function excerpt(text: string, words: readonly string[], length = 160): Part[] {
  const flat = text.replace(/\s+/g, " ").trim();
  const low = lower(flat);
  const first = low.length === flat.length ? Math.min(...words.map((word) => low.indexOf(word)).filter((at) => at >= 0)) : Infinity;
  // A little before the word, but no further on than it takes to show the end: a short text is all there.
  let start = Number.isFinite(first) ? Math.max(0, Math.min(first - Math.floor(length / 4), flat.length - length)) : 0;
  if (start > 0) {
    const space = flat.indexOf(" ", start);
    start = space >= 0 && space < first ? space + 1 : start;
  }
  let end = Math.min(flat.length, start + length);
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end);
    if (space > start + length / 2) end = space;
  }
  const parts = marked(flat.slice(start, end), words);
  if (start > 0) parts.unshift({ text: "… ", found: false });
  if (end < flat.length) parts.push({ text: " …", found: false });
  return parts;
}
