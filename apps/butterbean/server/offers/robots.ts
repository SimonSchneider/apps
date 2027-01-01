interface Rule {
  allow: boolean;
  pattern: string;
}

/** What a robots.txt says to us. An empty one allows everything. */
export class Robots {
  /** Milliseconds between visits. */
  delay = 0;
  private readonly rules: Rule[] = [];
  /** Open from and to, in minutes after midnight UTC. */
  private readonly visits: [from: number, to: number][] = [];

  /** Picks the group for the given name, or else the one for "*". */
  constructor(text: string, name: string) {
    const groups: { names: string[]; lines: [key: string, value: string][] }[] = [];
    let inNames = false;
    for (const line of text.split("\n")) {
      const [, key, value] = /^\s*([^:#]*?)\s*:([^#]*)/.exec(line)?.map((s) => s.trim()) ?? [];
      if (key === undefined || value === undefined || key.toLowerCase() === "sitemap") continue;
      const isName = key.toLowerCase() === "user-agent";
      if (isName && !inNames) groups.push({ names: [], lines: [] });
      if (isName) groups.at(-1)!.names.push(value.toLowerCase());
      else groups.at(-1)?.lines.push([key.toLowerCase(), value]);
      inNames = isName;
    }
    const of = (wanted: string) => groups.filter((g) => g.names.includes(wanted));
    const ours = of(name);
    for (const group of ours.length > 0 ? ours : of("*")) for (const [key, value] of group.lines) this.add(key, value);
  }

  private add(key: string, value: string): void {
    if ((key === "allow" || key === "disallow") && value) this.rules.push({ allow: key === "allow", pattern: value });
    if (key === "crawl-delay" && Number(value) > 0) this.delay = Math.min(Number(value), 3600) * 1000;
    const visit = key === "visit-time" && /^(\d\d):?(\d\d)\s*-\s*(\d\d):?(\d\d)/.exec(value);
    if (visit) {
      const [h1, m1, h2, m2] = visit.slice(1).map(Number) as [number, number, number, number];
      this.visits.push([h1 * 60 + m1, h2 * 60 + m2]);
    }
  }

  /** The longest rule that matches decides. */
  allows(path: string): boolean {
    let best: Rule = { allow: true, pattern: "" };
    for (const rule of this.rules) {
      const longer = rule.pattern.length - best.pattern.length;
      if ((longer > 0 || (longer === 0 && rule.allow)) && matches(rule.pattern, path)) best = rule;
    }
    return best.allow;
  }

  isOpen(now: number): boolean {
    const minute = new Date(now).getUTCHours() * 60 + new Date(now).getUTCMinutes();
    return this.visits.length === 0 || this.visits.some(([from, to]) => (from <= to ? from <= minute && minute < to : minute >= from || minute < to));
  }
}

/** A "*" is for anything, and a "$" at the end for the end of the path. */
function matches(pattern: string, path: string): boolean {
  const toEnd = pattern.endsWith("$");
  const [start, ...rest] = (toEnd ? pattern.slice(0, -1) : pattern).split("*") as [string, ...string[]];
  if (!path.startsWith(start)) return false;
  let at = start.length;
  const last = toEnd ? rest.pop() : "";
  for (const part of rest) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return last === undefined ? at === path.length : path.length - at >= last.length && path.endsWith(last);
}
