// What an Event adds, as its page lists it: every entry that is in the Event,
// by kind, each on the days it comes out at with the Event where it is now
// (pefigo's internal/model/event.go: EventView and its parts).
//
// An entry in an Event has no dates of its own. Each is days after the Event's
// date, so what is listed here follows from the Event's date alone.
import type { Row } from "platform/sync/store.ts";
import { type Day, dateOf, dayOf } from "../../../calc/day.ts";
import type { Book, Kind } from "../../../model/book.ts";
import { eventDates } from "../../../ui/edit.ts";
import { recurrenceSaid } from "../../../ui/fields/plain.ts";
import { percent, shortDate } from "../../../ui/format.ts";
import { kindNouns } from "../../../ui/names.ts";
import { rateOf } from "../../../calc/plans/index.ts";

type AnyRow = Row<Kind>;

/** A date of an entry: the day it comes out at, and how many days after the Event's date that is. */
export interface Placed {
  day: Day;
  offset: number;
}

/** The kinds the page lists apart, in its order. */
export type GroupId = "accounts" | "growth" | "transfers" | "salaries" | "bills" | "shares";

export interface Entry {
  row: AnyRow;
  kind: Kind;
  /** What kind of entry it is, in the words of the lists on its own page: "End". */
  label: string;
  /** The name it is listed by: its own, or that of what it is a part of. */
  name: string;
  /** What it says besides, such as a growth model's rate or a transfer's recurrence. */
  detail: string | undefined;
  /** Where it is edited: its own page, or the page of what it is a part of. */
  href: string;
  /** Its first day. An account, a Salary and a Bill have none. */
  start: Placed | undefined;
  /** The first day it no longer applies on, for a growth model, a parental leave and a Bill Amount that have one. */
  end: Placed | undefined;
  /**
   * For a part: where what it is a part of is, when that isn't this Event.
   * "" is the Baseline, and otherwise the name of the other Event. So an End
   * here of a transfer outside, or a round of an account that is there
   * anyway, is shown as what it is.
   */
  ownerIn: string | undefined;
  /** Whether the Event's page takes it out. An End leaves its Event on its own page only, as in pefigo. */
  removable: boolean;
}

export interface Group {
  id: GroupId;
  title: string;
  entries: Entry[];
}

/**
 * What each kind is called in its list on the page, in the short words of the
 * lists on its own page: under Salaries, an "Amount" is a salary's. In
 * pefigo's order of kinds (EventEntryKind), which the page lists them in.
 */
export const labels: { [K in Kind]?: string } = {
  account: "Account",
  growth: "Growth model",
  transfer: "Transfer",
  transferEnd: "End",
  salary: "Salary",
  salaryAmount: "Amount",
  salaryAdjustment: "Adjustment",
  partialLeave: "Partial parental leave",
  fullLeave: "Full parental leave",
  salaryEnd: "End",
  bill: "Bill",
  billAmount: "Amount",
  billEnd: "End",
  round: "Investment round",
  shareChange: "Share change",
};

/** Every kind of entry an Event can add, in pefigo's order. */
export const entryKinds = Object.keys(labels) as Kind[];

const groupOf: { [K in Kind]?: GroupId } = {
  account: "accounts",
  growth: "growth",
  transfer: "transfers",
  transferEnd: "transfers",
  salary: "salaries",
  salaryAmount: "salaries",
  salaryAdjustment: "salaries",
  partialLeave: "salaries",
  fullLeave: "salaries",
  salaryEnd: "salaries",
  bill: "bills",
  billAmount: "bills",
  billEnd: "bills",
  round: "shares",
  shareChange: "shares",
};

const groups: readonly { id: GroupId; title: string }[] = [
  { id: "accounts", title: "Accounts" },
  { id: "growth", title: "Growth models" },
  { id: "transfers", title: "Transfers" },
  { id: "salaries", title: "Salaries" },
  { id: "bills", title: "Bills" },
  { id: "shares", title: "Startup shares" },
];

/** Where each kind of thing is edited. The Money screens' addresses are theirs: this is the one place here that knows them. */
export const pageOf = {
  account: (id: string): string => `/balances/accounts/${id}`,
  transfer: (id: string): string => `/money/transfers/${id}`,
  salary: (id: string): string => `/money/salaries/${id}`,
  bill: (id: string): string => `/money/bills/item/${id}`,
  billAccount: (id: string): string => `/money/bills/${id}`,
  event: (id: string): string => `/future/events/${id}`,
};

/** What a part belongs to, and the page it is edited on. */
const owners: { [K in Kind]?: { field: string; of: "account" | "transfer" | "salary" | "bill" } } = {
  growth: { field: "account", of: "account" },
  transferEnd: { field: "transfer", of: "transfer" },
  salaryAmount: { field: "salary", of: "salary" },
  salaryAdjustment: { field: "salary", of: "salary" },
  partialLeave: { field: "salary", of: "salary" },
  fullLeave: { field: "salary", of: "salary" },
  salaryEnd: { field: "salary", of: "salary" },
  billAmount: { field: "bill", of: "bill" },
  billEnd: { field: "bill", of: "bill" },
  round: { field: "account", of: "account" },
  shareChange: { field: "account", of: "account" },
};

const value = (row: AnyRow, name: string): unknown => (row as unknown as Record<string, unknown>)[name] ?? null;

const isDate = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text);

/** The day of an Event. One without a date is at day 0, as pefigo places it. */
export function eventDay(event: Pick<Row<"event">, "date">): Day {
  return isDate(event.date) ? dayOf(event.date) : 0;
}

/** What an entry says besides its name. */
function detailOf(row: AnyRow): string | undefined {
  if (row.type === "growth") {
    const growth = row as Row<"growth">;
    const rate = rateOf(growth.rate);
    const model = growth.model === "lognormal" ? "Lognormal" : growth.model === "fixed" ? "Fixed" : growth.model;
    return Number.isNaN(rate.mean) ? model : `${model} ${rate.uncertain ? "about " : ""}${percent(rate.mean, 1)}`;
  }
  if (row.type === "transfer" || row.type === "salary") {
    const { recurrence, onceOffset } = row as Row<"transfer"> | Row<"salary">;
    // In an Event, one date is days after it and there is no pattern. The date itself is among the entry's dates.
    return recurrence === "" && onceOffset !== null ? "Once" : recurrenceSaid(recurrence);
  }
  return undefined;
}

/** A date of a row that is in an Event at a day, from the field that has it as days after the Event. */
function placedAt(row: AnyRow, offsetField: string, at: Day, whenNone: number | undefined): Placed | undefined {
  const stored = value(row, offsetField);
  const offset = typeof stored === "number" ? stored : whenNone;
  return offset === undefined ? undefined : { day: at + offset, offset };
}

/**
 * One row of an Event as its page lists it. Its dates are at the Event's own
 * date, whether the Event is planned or not.
 */
export function entryOf(book: Book, event: Row<"event">, row: AnyRow): Entry {
  const at = eventDay(event);
  const dates = eventDates[row.type] ?? {};
  const owner = owners[row.type];
  const ownerId = owner ? (value(row, owner.field) as string | null) : null;
  const owned = owner && ownerId !== null ? (book[owner.of] as AnyRow[]).find((o) => o.id === ownerId) : undefined;
  // A first day that isn't given is the Event's own date.
  let start = dates.first ? placedAt(row, dates.first[1], at, 0) : undefined;
  // A single transfer is on its one day, which is where it starts too.
  if (!start && dates.once) start = placedAt(row, dates.once[1], at, undefined);
  const end = dates.end ? placedAt(row, dates.end[1], at, undefined) : undefined;
  const ownName = value(row, "name");
  const name = typeof ownName === "string" ? ownName : ((owned && (value(owned, "name") as string)) ?? "");
  const ownerEvent = owned ? (value(owned, "event") as string | null) : event.id;
  const href = owner ? pageOf[owner.of](ownerId ?? "") : pageOf[row.type as "account" | "transfer" | "salary" | "bill"](row.id);
  return {
    row,
    kind: row.type,
    label: labels[row.type] ?? row.type,
    name: name || "No name",
    detail: detailOf(row),
    href,
    start,
    end,
    ownerIn: ownerEvent === event.id ? undefined : ownerEvent === null ? "" : (book.event.find((e) => e.id === ownerEvent)?.name ?? ""),
    removable: !row.type.endsWith("End"),
  };
}

const compare = <T>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

/** pefigo's order of an Event's parts: by first day, where none counts as day 0, then by kind, then by name. */
function byDayKindName(a: Entry, b: Entry): number {
  return compare(a.start?.day ?? 0, b.start?.day ?? 0) || compare(entryKinds.indexOf(a.kind), entryKinds.indexOf(b.kind)) || compare(a.name, b.name) || compare(a.row.id, b.row.id);
}

/** Every entry that is in an Event, in pefigo's order of kinds. */
export function entriesIn(book: Book, event: Row<"event">): Entry[] {
  const entries: Entry[] = [];
  for (const kind of entryKinds) {
    for (const row of book[kind] as AnyRow[]) if (value(row, "event") === event.id) entries.push(entryOf(book, event, row));
  }
  return entries;
}

/**
 * What an Event adds, by kind: accounts by name, and everything else by its
 * first day, as pefigo lists it. A kind without entries is left out.
 */
export function groupsOf(book: Book, event: Row<"event">): Group[] {
  const entries = entriesIn(book, event);
  return groups
    .map((group) => {
      const own = entries.filter((entry) => groupOf[entry.kind] === group.id);
      own.sort(group.id === "accounts" ? (a, b) => compare(a.name, b.name) || compare(a.row.id, b.row.id) : byDayKindName);
      return { ...group, entries: own };
    })
    .filter((group) => group.entries.length > 0);
}

/** "2 accounts, 1 growth model and 3 transfers": what is in an Event at a glance. Nothing for an empty one. */
export function glance(entries: readonly Entry[]): string {
  const said = entryKinds.flatMap((kind) => {
    const n = entries.filter((entry) => entry.kind === kind).length;
    return n === 0 ? [] : [`${n} ${kindNouns[kind][n === 1 ? 0 : 1]}`];
  });
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
}

/** How many dates move when the Event moves, and of how many entries. */
export function datesIn(entries: readonly Entry[]): { dates: number; entries: number } {
  let [dates, dated] = [0, 0];
  for (const entry of entries) {
    const n = (entry.start ? 1 : 0) + (entry.end ? 1 : 0);
    dates += n;
    if (n > 0) dated++;
  }
  return { dates, entries: dated };
}

/** "+31 days", "−5 days", "+1 day": how long after the Event's date a date is, as pefigo's formatOffset. */
export function offsetSaid(offset: number): string {
  const unit = Math.abs(offset) === 1 ? "day" : "days";
  return `${offset < 0 ? "\u2212" : "+"}${Math.abs(offset)}\u00a0${unit}`;
}

const at = (placed: Placed): string => `${shortDate(dateOf(placed.day))} (${offsetSaid(placed.offset)})`;

/** The days of an entry in words: "From 21 Mar 2028 (+20 days)". Nothing for an account, a Salary and a Bill, which have none. */
export function daysSaid(entry: Entry): string | undefined {
  if (!entry.start) return undefined;
  if (entry.kind.endsWith("End")) return `Ends on ${at(entry.start)}`;
  if (entry.end) return `${at(entry.start)} to ${at(entry.end)}`;
  const once = entry.kind === "round" || entry.kind === "shareChange" || entry.detail === "Once";
  return `${once ? "On" : "From"} ${at(entry.start)}`;
}

/** "a salary", "an account": what a part is a part of. */
function ownerSaid(kind: Kind): string {
  const noun = kindNouns[owners[kind]?.of ?? kind][0];
  return `${/^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
}

/** What kind of entry it is, and where what it is a part of is when that is elsewhere. */
export function kindSaid(entry: Entry): string {
  const said = [entry.label, entry.detail].filter((part) => part !== undefined).join(", ");
  if (entry.ownerIn === undefined) return said;
  return `${said}, of ${ownerSaid(entry.kind)} ${entry.ownerIn === "" ? "in the Baseline" : `in ${entry.ownerIn}`}`;
}
