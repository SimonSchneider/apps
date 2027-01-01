// Intervals as people type them, "2w4d". A month is 30 days and a year 365.
const units = [
  ["y", 365, "year"],
  ["m", 30, "month"],
  ["w", 7, "week"],
  ["d", 1, "day"],
] as const;

export const LONGEST = 36_500;

/** The number of days, or undefined if it makes no sense. A number alone is days. */
export function parseInterval(text: string): number | undefined {
  const compact = text.toLowerCase().replace(/\s+/g, "");
  if (!/^(\d+|(\d+[ymwd])+)$/.test(compact)) return undefined;
  let days = 0;
  for (const [, n, unit] of compact.matchAll(/(\d+)([ymwd]?)/g)) days += Number(n) * (units.find(([u]) => u === unit)?.[1] ?? 1);
  return days >= 1 && days <= LONGEST ? days : undefined;
}

function parts(days: number): [number, (typeof units)[number]][] {
  const out: [number, (typeof units)[number]][] = [];
  for (const unit of units) {
    const n = Math.floor(days / unit[1]);
    if (n > 0) out.push([n, unit]);
    days -= n * unit[1];
  }
  return out;
}

/** "2w4d", for 18. */
export const formatInterval = (days: number): string => parts(days).map(([n, [u]]) => `${n}${u}`).join("");

/** "Every 2 weeks and 4 days, so 18 days". */
export function describeInterval(days: number): string {
  const all = parts(days);
  const words = all.map(([n, [, , name]]) => `${n} ${name}${n === 1 ? "" : "s"}`);
  if (all.length === 1 && all[0]![0] === 1) return days < 30 ? `Every ${all[0]![1][2]}` : `Every ${all[0]![1][2]}, so ${days} days`;
  const text = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0];
  return `Every ${text}${all.every(([, [u]]) => u === "d") || (all.length === 1 && all[0]![1][0] === "w") ? "" : `, so ${days} days`}`;
}
