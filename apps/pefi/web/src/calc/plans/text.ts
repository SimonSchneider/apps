/**
 * Orders as pefigo has them. Go and SQLite compare texts byte by byte in
 * UTF-8, which is the order of the characters' numbers. JavaScript compares
 * halves of characters, which differs for emoji and other characters outside
 * the first 65,536.
 */

/** Go's cmp.Compare of two texts. */
export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x === y) continue;
    // The halves of a character above U+FFFF sort after every other character, as the character does.
    if (x >= 0xd800) x = x >= 0xe000 ? x - 0x800 : x + 0x2000;
    if (y >= 0xd800) y = y >= 0xe000 ? y - 0x800 : y + 0x2000;
    return x < y ? -1 : 1;
  }
  return a.length < b.length ? -1 : a.length > b.length ? 1 : 0;
}

/** Go's cmp.Compare of two numbers that are numbers. */
export function compareNumber(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A copy in the order of compare. Like Go's stable sorts and SQLite's, what compares equal stays in the order given. */
export function sorted<T>(rows: readonly T[], compare: (a: T, b: T) => number): T[] {
  return [...rows].sort(compare);
}

/** By a day and then an ID: stored offsets don't sort as the days they place at. Of two on one day, the one with the later ID comes last. */
export function byDayAndId<T extends { readonly id: string }>(day: (entry: T) => number): (a: T, b: T) => number {
  return (a, b) => compareNumber(day(a), day(b)) || compareText(a.id, b.id);
}
