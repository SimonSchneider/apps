// What people can do with chores, for every screen that has them.
import type { Row, Store } from "platform/sync/store.ts";
import { add, between, today } from "./days.ts";
import { nextDue, unmoved } from "./due.ts";
import type { Types } from "./schema.ts";

/** A chore with what follows from when it was done. */
export interface Chore {
  row: Row<"chore">;
  /** All times that it was done, the latest first. */
  dones: Row<"done">[];
  /** Undefined if there's nothing left to do. */
  due: string | undefined;
}

const byDue = (a: Chore, b: Chore) => compare(a.due!, b.due!) || a.row.name.localeCompare(b.row.name) || compare(a.row.id, b.row.id);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

let known: { store: Store; version: number; chores: Map<string, Chore> } | undefined;

/** All chores by their ids. */
export function chores(store: Store): Map<string, Chore> {
  if (known?.store === store && known.version === store.version) return known.chores;
  const out = new Map<string, Chore>();
  for (const row of store.all("chore")) out.set(row.id, { row, dones: [], due: undefined });
  for (const done of store.all("done")) out.get(done.chore ?? "")?.dones.push(done);
  for (const chore of out.values()) {
    chore.dones.sort((a, b) => compare(b.day, a.day));
    chore.due = nextDue(chore.row, chore.dones[0], chore.dones.length);
  }
  known = { store, version: store.version, chores: out };
  return out;
}

export interface Group {
  title: string;
  /** Whether it's shown without asking for it. */
  open: boolean;
  /** What it says without chores. Groups without this only show with chores. */
  empty: string | undefined;
  chores: Chore[];
}

/** What they're called, up to how many days from now, whether they're open, and what they say when empty, if they show then. */
const groups: [string, number, boolean, string?][] = [
  ["Overdue", -1, true],
  ["Today", 0, true, "Nothing to do today"],
  ["Tomorrow", 1, true, "Nothing to do tomorrow"],
  ["This week", 7, true],
  ["This month", 30, false],
  ["Later", Infinity, false],
];

/** What there's left to do, by when. */
export function grouped(all: Iterable<Chore>, now = today()): Group[] {
  const sorted = [...all].filter((c) => c.due !== undefined).sort(byDue);
  let from = 0;
  return groups.flatMap(([title, days, open, empty]) => {
    let to = from;
    while (to < sorted.length && !(between(now, sorted[to]!.due!) > days)) to++;
    const chores = sorted.slice(from, to);
    from = to;
    return chores.length > 0 || empty ? [{ title, open, empty, chores }] : [];
  });
}

/** Notes that a chore was done, and returns a way to undo that. */
export function complete(store: Store, { row, dones }: Chore, by: string, day = today()): () => void {
  const last = dones[0];
  const id = `${row.id}-${day}`;
  const before = dones.find((d) => d.id === id);
  // Doing it ends a move, as it's then done on another day than before. This is
  // for doing it a second time on the same day.
  const again = row.movedTo && row.movedFrom === day && last?.day === day;
  const { movedTo } = row;
  store.batch(() => {
    store.put("done", id, row.scope, { chore: row.id, day, due: unmoved(row, last), name: by });
    if (again) store.update(row, { movedTo: "" });
  });
  return () =>
    store.batch(() => {
      if (before) store.put("done", id, row.scope, { chore: row.id, day, due: before.due, name: before.name });
      else {
        const done = store.get("done", id);
        if (done) store.remove(done);
      }
      if (again) store.update(row, { movedTo });
    });
}

/** What people say about a chore. */
export type Values = Pick<Types["chore"], "name" | "link" | "repeat" | "interval" | "on" | "date" | "times">;

/** Changes what someone said about a chore. */
export function change(store: Store, { row, dones }: Chore, values: Values): void {
  const changed: Partial<Types["chore"]> = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== row[name as keyof Values]));
  const scheduled = ["repeat", "interval", "on", "date"].some((name) => name in changed);
  store.batch(() => {
    // Where it was moved to, and which day it was done for, are about how it used to repeat.
    if (scheduled && row.movedTo) Object.assign(changed, { movedTo: "", movedFrom: "" });
    if (scheduled && dones[0]?.due) store.update(dones[0], { due: "" });
    if (Object.keys(changed).length > 0) store.update(row, changed);
  });
}

/** The day that a chore was due before someone moved it, or undefined if nobody did, or it was done since. */
export function dueBefore({ row, dones, due }: Chore): string | undefined {
  const moved = due !== undefined && row.movedTo === due && row.movedFrom === (dones[0]?.day ?? "");
  return moved ? unmoved(row, dones[0]) : undefined;
}

/** Moves a chore to another day until it's done, and returns a way to undo that. */
export function move(store: Store, { row, dones }: Chore, day: string): () => void {
  const { movedTo, movedFrom } = row;
  store.update(row, { movedTo: day, movedFrom: dones[0]?.day ?? "" });
  return () => store.update(row, { movedTo, movedFrom });
}

/** The days that "not today" offers. */
export function laterDays(now = today()): { label: string; day: string }[] {
  const saturday = 6;
  const from = new Date(`${now}T00:00:00Z`).getUTCDay();
  const weekend = add(now, (saturday - from + 7) % 7 || 7);
  const monday = add(now, (1 - from + 7) % 7 || 7);
  return [
    { label: "Tomorrow", day: add(now, 1) },
    { label: "In 2 days", day: add(now, 2) },
    { label: "Saturday", day: weekend },
    { label: "Monday", day: monday },
    { label: "In a week", day: add(now, 7) },
  ].filter((o, i, all) => all.findIndex((other) => other.day === o.day) === i);
}

/** A link that's safe to open, or undefined. People may leave out the https. */
export function address(link: string): string | undefined {
  const text = link.trim();
  if (!text) return undefined;
  const whole = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(whole)) return undefined;
  const { protocol, href } = new URL(whole);
  return /^https?:$/.test(protocol) ? href : undefined;
}
