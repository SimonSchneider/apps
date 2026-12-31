// Changing what is stored in more than one place at once: deleting something
// with what depends on it, and moving an entry into, out of or between Events.
// Each is worked out first, as a Step that says what it removes and changes,
// then made in one batch, and can be undone as one.
//
// The server has no foreign keys: nothing goes with its parent by itself. So
// `references` says, once, for every reference in the schema, what pefigo's
// database did when the thing referred to was deleted (the ON DELETE of its
// migrations). web/test/edit.test.ts holds it against the schema, so that a
// new type or reference can't be forgotten.
import type { Fields, Json } from "platform/sync/protocol.ts";
import type { Row, Store } from "platform/sync/store.ts";
import type { Toast } from "platform/ui/toast.tsx";
import { dateOf, dayOf, fromParts, parts, type Day } from "../calc/day.ts";
import { kinds, type Book, type Kind } from "../model/book.ts";
import type { Types } from "../schema.gen.ts";
import { kindNouns } from "./names.ts";

/** What happens to a row when what one of its references points at is deleted: it goes too, or only loses the reference. */
export interface Rule {
  to: Kind;
  then: "delete" | "clear";
}

const gone = (to: Kind): Rule => ({ to, then: "delete" });
const cleared = (to: Kind): Rule => ({ to, then: "clear" });
const inEvent = { event: gone("event") };

/** Every reference of every type. A type without any still has its line, so that a new type has to be thought about. */
export const references: { [K in Kind]: { [F in keyof Types[K]]?: Rule } } = {
  accountType: {},
  category: {},
  account: { accountType: cleared("accountType"), category: cleared("category"), payoutTo: cleared("account"), ...inEvent },
  balance: { account: gone("account") },
  growth: { account: gone("account"), ...inEvent },
  // A transfer goes with either of its accounts, as in pefigo.
  transfer: { from: gone("account"), to: gone("account"), category: cleared("category"), ...inEvent },
  transferEnd: { transfer: gone("transfer"), ...inEvent },
  // A salary and a bill account stay, and are then paid to or from nowhere.
  salary: { to: cleared("account"), pension: cleared("account"), category: cleared("category"), ...inEvent },
  salaryAmount: { salary: gone("salary"), ...inEvent },
  salaryAdjustment: { salary: gone("salary"), ...inEvent },
  partialLeave: { salary: gone("salary"), ...inEvent },
  fullLeave: { salary: gone("salary"), ...inEvent },
  salaryEnd: { salary: gone("salary"), ...inEvent },
  billAccount: { from: cleared("account") },
  bill: { billAccount: gone("billAccount"), category: cleared("category"), ...inEvent },
  billAmount: { bill: gone("bill"), ...inEvent },
  billEnd: { bill: gone("bill"), ...inEvent },
  round: { account: gone("account"), ...inEvent },
  shareChange: { account: gone("account"), cash: cleared("account"), ...inEvent },
  // An option goes with the account that pays for it too.
  option: { account: gone("account"), source: gone("account") },
  event: {},
  specialDate: {},
  rate: {},
  yearlyParams: {},
};

type AnyRow = Row<Kind>;

/** A row and the fields it gets. What they were is in the row. */
export interface Change {
  row: AnyRow;
  fields: Fields;
}

/** What one step does to an economy. */
export interface Step {
  removed: AnyRow[];
  changed: Change[];
}

const field = (row: AnyRow, name: string): Json => (row as unknown as Record<string, Json>)[name] ?? null;

/**
 * Deleting rows as pefigo's database did: with everything that can't be
 * without them, and that again with what can't be without it. What only
 * pointed at something that goes loses the reference.
 */
export function removing(book: Book, rows: readonly AnyRow[]): Step {
  // Who refers to what.
  const referring = new Map<string, { row: AnyRow; name: string; then: Rule["then"] }[]>();
  for (const kind of kinds) {
    for (const [name, rule] of Object.entries(references[kind]) as [string, Rule][]) {
      for (const row of book[kind] as AnyRow[]) {
        const target = field(row, name);
        if (typeof target !== "string") continue;
        const list = referring.get(target);
        if (list) list.push({ row, name, then: rule.then });
        else referring.set(target, [{ row, name, then: rule.then }]);
      }
    }
  }
  const removed = new Map<string, AnyRow>(rows.map((row) => [row.id, row]));
  const losing = new Map<string, Change>();
  const queue = [...rows];
  for (let row = queue.pop(); row; row = queue.pop()) {
    for (const from of referring.get(row.id) ?? []) {
      if (removed.has(from.row.id)) continue;
      if (from.then === "delete") {
        removed.set(from.row.id, from.row);
        queue.push(from.row);
      } else {
        const change = losing.get(from.row.id) ?? { row: from.row, fields: {} };
        change.fields[from.name] = null;
        losing.set(from.row.id, change);
      }
    }
  }
  return { removed: [...removed.values()], changed: [...losing.values()].filter((c) => !removed.has(c.row.id)) };
}

/**
 * Making a Startup Share account an ordinary one, which holds money: it loses
 * the settings of its shares, and its investment rounds, share changes and
 * options go, as nothing shows or counts them without it. pefigo left them
 * behind, unseen. It is one step, so that one Undo brings all of it back.
 */
export function toOrdinary(book: Book, account: Row<"account">): Step {
  const parts = ([...book.round, ...book.shareChange, ...book.option] as AnyRow[]).filter((part) => field(part, "account") === account.id);
  const step = removing(book, parts);
  const settings = onlyChanges({ row: account, fields: { startup: false, taxRate: null, valuationDiscount: null } });
  return { removed: step.removed, changed: [...step.changed, settings].filter((c) => Object.keys(c.fields).length > 0) };
}

// ---- Events -------------------------------------------------------------------

/**
 * The dates of an entry that can be in an Event, each with the field that has
 * it as days after the Event's date. A first day that isn't given in an Event
 * is the Event's own date. `once` is a recurrence that can be one date, and
 * `owner` the reference to what a part belongs to and follows between Events.
 */
interface Dates {
  first?: readonly [string, string];
  end?: readonly [string, string];
  once?: readonly [string, string];
  owner?: string;
}

const start = ["start", "startOffset"] as const;
const end = ["end", "endOffset"] as const;
const date = ["date", "offset"] as const;
const once = ["recurrence", "onceOffset"] as const;

/** Every type that has an event, as pefigo's fifteen kinds of entry. */
export const eventDates: { [K in Kind]?: Dates } = {
  account: {},
  growth: { first: start, end },
  transfer: { first: start, once },
  transferEnd: { first: date, owner: "transfer" },
  salary: { once },
  salaryAmount: { first: start, owner: "salary" },
  salaryAdjustment: { first: start, owner: "salary" },
  partialLeave: { first: start, end, owner: "salary" },
  fullLeave: { first: start, end, owner: "salary" },
  salaryEnd: { first: date, owner: "salary" },
  bill: {},
  billAmount: { first: start, end, owner: "bill" },
  billEnd: { first: date, owner: "bill" },
  round: { first: date },
  shareChange: { first: date },
};

type Dated = { date: string } | undefined;

/** The day of a date pattern that is one date, as pefigo's fixedDate: three numbers that are a day of the calendar. */
export function oneDate(pattern: string): Day | undefined {
  const given = pattern.split("-");
  if (given.length !== 3 || !given.every((part) => /^[0-9]{1,9}$/.test(part))) return undefined;
  const [year, month, day] = given.map(Number) as [number, number, number];
  const found = fromParts(year, month, day);
  const real = parts(found);
  return real.year === year && real.month === month && real.day === day ? found : undefined;
}

/**
 * The fields a row gets when it goes from one Event to another, or to or from
 * the Baseline (undefined). The days it applies on stay, as in pefigo: they
 * are stored again as days after the new Event's date, or as dates. A first
 * day of 1970-01-01, which is none, becomes the date of the Event it joins.
 */
export function movedDates(row: AnyRow, from: Dated, to: (Dated & { id: string }) | undefined): Fields {
  const dates = eventDates[row.type];
  if (!dates) throw new Error(`a ${row.type} can't be in an Event`);
  const fields: Fields = { event: to?.id ?? null };
  const at = (event: Dated): Day => (event && event.date !== "" ? dayOf(event.date) : 0);
  const shown = ([name, offset]: readonly [string, string], whenNone: number | undefined): Day | undefined => {
    if (from) return typeof field(row, offset) === "number" ? at(from) + (field(row, offset) as number) : whenNone === undefined ? undefined : at(from) + whenNone;
    const stored = field(row, name);
    return typeof stored === "string" && stored !== "" ? dayOf(stored) : whenNone;
  };
  const store = ([name, offset]: readonly [string, string], day: Day | undefined) => {
    fields[name] = to || day === undefined ? "" : dateOf(day);
    fields[offset] = to && day !== undefined ? day - at(to) : null;
  };
  if (dates.first) {
    const day = shown(dates.first, 0)!;
    store(dates.first, to && day === 0 ? at(to) : day);
  }
  if (dates.end) store(dates.end, shown(dates.end, undefined));
  if (dates.once) {
    const [name, offset] = dates.once;
    const pattern = field(row, name) as string;
    // In an Event, one date is the days after it and there is no pattern. A pattern that repeats is the same everywhere.
    const day = from ? (pattern === "" && typeof field(row, offset) === "number" ? at(from) + (field(row, offset) as number) : undefined) : oneDate(pattern);
    if (day !== undefined) {
      fields[name] = to ? "" : dateOf(day);
      fields[offset] = to ? day - at(to) : null;
    }
  }
  return fields;
}

const eventOf = (book: Book, row: AnyRow): Row<"event"> | undefined => {
  const id = field(row, "event");
  return typeof id === "string" ? book.event.find((e) => e.id === id) : undefined;
};

/**
 * Moving an entry to another Event, or to the Baseline (undefined). A
 * Transfer Template, a Salary and a Bill bring along their parts that were
 * where they were. Parts in other Events stay there.
 */
export function moving(book: Book, row: AnyRow, to: Row<"event"> | undefined): Step {
  const from = eventOf(book, row);
  const was = field(row, "event");
  const changed: Change[] = [{ row, fields: movedDates(row, from, to) }];
  for (const kind of kinds) {
    const owner = eventDates[kind]?.owner;
    if (owner === undefined || references[kind][owner as never] === undefined || (references[kind][owner as never] as Rule).to !== row.type) continue;
    for (const part of book[kind] as AnyRow[]) {
      if (field(part, owner) === row.id && field(part, "event") === was) changed.push({ row: part, fields: movedDates(part, from, to) });
    }
  }
  return { removed: [], changed: changed.map(onlyChanges).filter((c) => Object.keys(c.fields).length > 0) };
}

/** Deleting an Event and keeping what is in it: every entry joins the Baseline on the days it applied on. */
export function dissolving(book: Book, event: Row<"event">): Step {
  const changed: Change[] = [];
  for (const kind of kinds) {
    if (!eventDates[kind]) continue;
    for (const row of book[kind] as AnyRow[]) if (field(row, "event") === event.id) changed.push({ row, fields: movedDates(row, event, undefined) });
  }
  return { removed: [event], changed: changed.map(onlyChanges) };
}

/** A change without the fields that already are what it says. */
function onlyChanges(change: Change): Change {
  return { row: change.row, fields: Object.fromEntries(Object.entries(change.fields).filter(([name, value]) => field(change.row, name) !== value)) };
}

// ---- doing and undoing ----------------------------------------------------------

/** Makes a step, as one batch: all of it or nothing. */
export function make(store: Store, step: Step): void {
  store.batch(() => {
    for (const { row, fields } of step.changed) store.update(row, fields as never);
    for (const row of step.removed) store.remove(row);
  });
}

/** Takes a step back. A field that was changed again since is left as it is now. */
export function unmake(store: Store, step: Step): void {
  store.batch(() => {
    for (const row of step.removed) store.restore(row);
    for (const { row, fields } of step.changed) {
      const now = store.get(row.type, row.id) as AnyRow | undefined;
      if (!now) continue;
      const back = Object.fromEntries(
        Object.keys(fields)
          .filter((name) => field(now, name) === fields[name])
          .map((name) => [name, field(row, name)]),
      );
      if (Object.keys(back).length > 0) store.update(now, back as never);
    }
  });
}

/** "12 balances and 2 transfers": what a step removes besides the rows it was asked to. */
export function alsoRemoved(step: Step, asked: readonly AnyRow[]): string {
  const counts = new Map<Kind, number>();
  for (const row of step.removed) if (!asked.includes(row)) counts.set(row.type, (counts.get(row.type) ?? 0) + 1);
  const said = kinds.filter((kind) => counts.has(kind)).map((kind) => `${counts.get(kind)} ${kindNouns[kind][counts.get(kind) === 1 ? 0 : 1]}`);
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
}

interface Doing {
  store: Store;
  toast: (toast: Toast) => void;
}

/** Makes a step and says so, with a way to take it back. */
export function makeWithUndo(app: Doing, step: Step, text: string): void {
  make(app.store, step);
  app.toast({ text, action: { label: "Undo", run: () => unmake(app.store, step) } });
}

/**
 * Deletes a row with everything that depends on it, and offers to undo all of
 * it. The message names what else went: "Savings is deleted, with 12 balances
 * and 2 transfers".
 */
export function deleteWithUndo(app: Doing, book: Book, row: AnyRow, name: string): void {
  const step = removing(book, [row]);
  const also = alsoRemoved(step, [row]);
  makeWithUndo(app, step, `${name} is deleted${also ? `, with ${also}` : ""}`);
}
