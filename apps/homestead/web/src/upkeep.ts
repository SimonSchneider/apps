// What has to be done on a property and when, and the log of what was done.
// Nothing here draws anything, so that screens and tools for assistants do the same.
import { add, today } from "platform/days.ts";
import { dueBefore, moveTo, nextDue, reschedules, staysMoved, unmoved } from "platform/due.ts";
import type { Row, Store } from "platform/sync/store.ts";
import type { Guide } from "./guides.ts";
import { withAllInside, wayTo, type Place } from "./places.ts";
import type { Types } from "./schema.ts";

export type Task = Row<"task">;
/** A line in the log. */
export type Entry = Row<"record">;

/** A task with what follows from when it was done. */
export interface Upkeep {
  task: Task;
  /** All times that it was done, the latest first. */
  done: Entry[];
  /** Undefined if there's nothing left to do. */
  due: string | undefined;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The log, the latest first. */
export const latestFirst = (entries: readonly Entry[]): Entry[] =>
  entries.toSorted((a, b) => compare(b.day, a.day) || (b.createdAt ?? 0) - (a.createdAt ?? 0) || compare(a.id, b.id));

/** All tasks of a property. What's due first comes first, and what's finished last. */
export function upkeepOf(store: Store, scope: string): Upkeep[] {
  const done = new Map<string, Entry[]>();
  for (const entry of latestFirst(store.all("record", scope))) {
    if (!entry.task) continue;
    const same = done.get(entry.task);
    if (same) same.push(entry);
    else done.set(entry.task, [entry]);
  }
  return store
    .all("task", scope)
    .map((task) => {
      const entries = done.get(task.id) ?? [];
      return { task, done: entries, due: nextDue(task, entries[0], entries.length) };
    })
    .sort((a, b) => compare(a.due ?? "~", b.due ?? "~") || compare(a.task.name, b.task.name) || compare(a.task.id, b.task.id));
}

/** A place and everything in it: other places, and things. */
export function idsIn(store: Store, place: Place): Set<string> {
  const ids = new Set(withAllInside(store.all("place", place.scope), place).map((p) => p.id));
  for (const thing of store.all("thing", place.scope)) if (ids.has(thing.place ?? "")) ids.add(thing.id);
  return ids;
}

export interface Plan {
  late: Upkeep[];
  /** What's due from today to the end of the month. */
  month: Upkeep[];
  later: Upkeep[];
}

/** What there's left to do, by when. */
export function planned(all: readonly Upkeep[], now: string): Plan {
  const plan: Plan = { late: [], month: [], later: [] };
  for (const upkeep of all) {
    if (upkeep.due === undefined) continue;
    (upkeep.due < now ? plan.late : upkeep.due.slice(0, 7) === now.slice(0, 7) ? plan.month : plan.later).push(upkeep);
  }
  return plan;
}

/** How much is late, and how much is due this month. */
export interface Mark {
  late: number;
  month: number;
}

/** What needs something now, by id: things and places, and the places that those are in. */
export function marksOf(store: Store, scope: string, now: string): Map<string, Mark> {
  const marks = new Map<string, Mark>();
  const plan = planned(upkeepOf(store, scope), now);
  const places = store.all("place", scope);
  for (const when of ["late", "month"] as const) {
    for (const { task } of plan[when]) {
      const thing = store.get("thing", task.about ?? "");
      const place = places.find((p) => p.id === (thing ? thing.place : task.about));
      for (const row of [thing, place, ...(place ? wayTo(places, place) : [])]) {
        if (!row) continue;
        const mark = marks.get(row.id) ?? { late: 0, month: 0 };
        mark[when]++;
        marks.set(row.id, mark);
      }
    }
  }
  return marks;
}

/**
 * Writes in the log that a task was done on a day, and returns a way to undo
 * that. A task is done at most once a day, so two people who tick the same one
 * mean the same.
 */
export function complete(store: Store, { task, done }: Upkeep, by: string, day = today()): () => void {
  const last = done[0];
  const { movedTo } = task;
  // This is for a second time on the day after which it was moved.
  const again = staysMoved(task, last, day);
  const isNew = !done.some((entry) => entry.day === day);
  let id = `${task.id}-${day}`;
  // Someone may have written another day on that one since.
  if (store.get("record", id)) id = crypto.randomUUID();
  // What was said about one that was deleted isn't about this one.
  const cleared = store.entity(id) && { cost: null, note: "" };
  store.batch(() => {
    if (isNew) store.put("record", id, task.scope, { text: task.name, about: task.about, task: task.id, day, due: unmoved(task, last), by, createdAt: Date.now(), ...cleared });
    if (again) store.update(task, { movedTo: "" });
  });
  return () =>
    store.batch(() => {
      const entry = isNew && store.get("record", id);
      if (entry) store.remove(entry);
      if (again) store.update(task, { movedTo });
    });
}

/** The times that a guide was done, the latest first. */
export const timesDone = (store: Store, guide: Guide): Entry[] => latestFirst(store.all("record", guide.scope).filter((entry) => entry.guide === guide.id));

/**
 * Writes in the log that a guide was done, and returns a way to undo that. Like
 * a task, it's done at most once a day. Undefined if the log has it already.
 */
export function finish(store: Store, guide: Guide, by: string, day = today()): (() => void) | undefined {
  if (timesDone(store, guide).some((entry) => entry.day === day)) return undefined;
  let id = `${guide.id}-${day}`;
  // Someone may have written another day on that one since.
  if (store.get("record", id)) id = crypto.randomUUID();
  // What was said about one that was deleted isn't about this one.
  const cleared = store.entity(id) && { cost: null, note: "" };
  store.put("record", id, guide.scope, { text: guide.name, about: guide.about, guide: guide.id, day, by, createdAt: Date.now(), ...cleared });
  return () => {
    const entry = store.get("record", id);
    if (entry) store.remove(entry);
  };
}

/** Moves a task to another day until it's done, and returns a way to undo that. */
export function move(store: Store, { task, done }: Upkeep, day: string): () => void {
  const { movedTo, movedFrom } = task;
  store.update(task, moveTo(day, done[0]));
  return () => store.update(task, { movedTo, movedFrom });
}

/** The day that a task was due before someone moved it, or undefined if nobody did, or it was done since. */
export const movedFrom = ({ task, done }: Upkeep): string | undefined => dueBefore(task, done[0], done.length);

/** What people say about a task. Its note they write on its screen. */
export type TaskValues = Pick<Types["task"], "name" | "about" | "repeat" | "interval" | "on" | "date">;

export const newTask = (store: Store, scope: string, values: TaskValues, now = today()): string => store.create("task", scope, { ...values, createdOn: now, createdAt: Date.now() });

/** Changes what someone said about a task. */
export function change(store: Store, { task, done }: Upkeep, values: Partial<TaskValues>): void {
  const changed: Partial<Types["task"]> = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== task[name as keyof TaskValues]));
  const scheduled = reschedules(changed);
  store.batch(() => {
    if (scheduled && task.movedTo) Object.assign(changed, { movedTo: "", movedFrom: "" });
    if (scheduled && done[0]?.due) store.update(done[0], { due: "" });
    if (Object.keys(changed).length > 0) store.update(task, changed);
  });
}

/** Deletes a line of the log with its photos, and returns a way to undo that. If it was a task's, that wasn't done then. */
export function removeEntry(store: Store, entry: Entry): () => void {
  const rows = [...store.all("file", entry.scope).filter((file) => file.about === entry.id), entry];
  store.batch(() => rows.forEach((row) => store.remove(row)));
  return () => store.batch(() => rows.toReversed().forEach((row) => store.restore(row)));
}

/** Something that's to be done on a day, as far as anyone can know now. */
export interface Expected {
  upkeep: Upkeep;
  day: string;
}

export interface Month {
  /** "2027-01". */
  month: string;
  /** What was done then, the latest first. */
  done: Entry[];
  /** What's to be done then, each task once, on the first of its days. */
  expected: Expected[];
}

/**
 * The months of a year, with what was done and what's to come. That takes for
 * granted that everything is done on the day it's due, and what's late today.
 */
export function monthsOf(year: string, all: readonly Upkeep[], entries: readonly Entry[], now: string): Month[] {
  const months = Array.from({ length: 12 }, (_, i): Month => ({ month: `${year}-${String(i + 1).padStart(2, "0")}`, done: [], expected: [] }));
  const at = (day: string) => (day.slice(0, 4) === year ? months[Number(day.slice(5, 7)) - 1] : undefined);
  for (const entry of latestFirst(entries)) at(entry.day)?.done.push(entry);
  for (const upkeep of all) for (const day of daysOf(upkeep, now, `${year}-12-31`)) {
    const month = at(day);
    if (month && month.expected.at(-1)?.upkeep !== upkeep) month.expected.push({ upkeep, day });
  }
  for (const { expected } of months) expected.sort((a, b) => compare(a.day, b.day) || compare(a.upkeep.task.name, b.upkeep.task.name));
  return months;
}

/** The days on which a task is to be done until another day, if it's always done in time from now on. */
function* daysOf({ task, done, due }: Upkeep, now: string, until: string): Generator<string> {
  if (due === undefined) return;
  // A move is only about the next time.
  const schedule = { ...task, movedTo: "", movedFrom: "" };
  let day = due < now ? now : due;
  let last = { day, due: unmoved(task, done[0]) };
  for (let count = done.length + 1; day <= until; count++) {
    yield day;
    const next = nextDue(schedule, last, count);
    if (next === undefined || !(next > day)) return;
    day = next;
    last = { day, due: day };
  }
}

export interface Year {
  year: string;
  entries: Entry[];
  /** What it all cost, or undefined if nobody said. */
  cost: number | undefined;
}

/** The log by year, the latest first. */
export function byYear(entries: readonly Entry[]): Year[] {
  const years = new Map<string, Entry[]>();
  for (const entry of latestFirst(entries)) {
    const year = entry.day.slice(0, 4);
    const same = years.get(year);
    if (same) same.push(entry);
    else years.set(year, [entry]);
  }
  return [...years].map(([year, entries]) => {
    const costs = entries.flatMap(({ cost }) => (cost === null ? [] : [cost]));
    // In hundredths, as 0.1 + 0.2 isn't 0.3.
    return { year, entries, cost: costs.length > 0 ? costs.reduce((sum, cost) => sum + Math.round(cost * 100), 0) / 100 : undefined };
  });
}

/** An amount as people type it in either language, "1 890,50" or "1,890.50". Undefined if it isn't one. */
export function parseCost(text: string): number | undefined {
  const compact = text.replace(/\s/g, "");
  // Three digits after the last sign are thousands, as no cost has thousandths.
  const [, whole, part = ""] = /^(\d[\d.,]*?)(?:[.,](\d{1,2}))?$/.exec(compact) ?? [];
  if (whole === undefined || !/^(\d+|\d{1,3}([.,]\d{3})+)$/.test(whole)) return undefined;
  return Number(`${whole.replace(/[.,]/g, "")}.${part || 0}`);
}

export const CURRENCIES = ["SEK", "EUR", "NOK", "DKK", "ISK", "GBP", "CHF", "PLN", "USD"] as const;

export const currencyOf = (property: Pick<Types["property"], "currency"> | undefined): string => (/^[A-Z]{3}$/.test(property?.currency ?? "") ? property!.currency : "SEK");

/** The days that moving a task offers, each so many days from now. */
export const laterDays = (now: string): string[] => [1, 7, 30].map((days) => add(now, days));
