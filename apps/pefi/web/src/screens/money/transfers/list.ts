// What the list of Transfer Templates shows: pefigo's rows in pefigo's order,
// each said for a screen. The numbers and the order are `transferTemplates` of
// calc/plans: nothing is worked out here.
import { dateOf } from "../../../calc/day.ts";
import type { Household, LeftOut, RowShown, SourceShown, TemplateShown, TransferState, UnavailableShown } from "../../../calc/plans/index.ts";
import { defaultCurrency, transferTemplates } from "../../../calc/plans/index.ts";
import type { Paint } from "../../../ui/charts/colors.ts";
import { inSentence, paintOf, recurrenceSaid } from "../../../ui/fields/plain.ts";
import { amount, percent, shortDate } from "../../../ui/format.ts";
import { moneyPlace, sourceHref } from "../links.ts";
import { type Direction, directionOf, recurring, routeSaid } from "./said.ts";

export const stateNames: Record<TransferState, string> = { active: "Active", inactive: "Inactive", disabled: "Disabled" };

/** How pefigo writes a start that was never given. */
const NO_START = "1970-01-01";

export interface Line {
  id: string;
  name: string;
  state: TransferState;
  direction: Direction;
  /** "Checking → Savings" */
  route: string;
  /** What it moves when it is charged today: 0 unless it is active. A group's is the total of its members. */
  amount: number;
  /** What is stored where that isn't what it moves: its percentage, or a fixed amount more than 1 away. */
  configured: string | undefined;
  /** Its days, as far as they say something: "Starts 1 Mar 2027", "Until 1 Jan 2028", and for a member of a group always. */
  when: string | undefined;
  priority: number;
  /** The day of one that is charged once. */
  once: string | undefined;
  /** What makes it, when it isn't a stored one. */
  source: SourceShown["type"] | undefined;
  /** The name of the Event it is in. */
  event: string | undefined;
  category: { name: string; paint: Paint } | undefined;
  /** Where it is edited: its own page, or the Salary, the Bill or the Bill account that makes it. Nothing for a group of stored ones. */
  href: string | undefined;
  members: Line[];
}

/** The rows that recur alike, under their recurrence in words. */
export interface Section {
  heading: string;
  lines: Line[];
}

export interface LeftOutLine {
  id: string;
  name: string;
  route: string;
  /** What it would move, and when. */
  does: string;
  /** Why the Baseline leaves it out. */
  why: string;
  href: string | undefined;
}

export interface UnavailableLine {
  name: string;
  what: string;
  reason: string;
  href: string | undefined;
}

export interface Listed {
  sections: Section[];
  /** How many Transfer Templates the list has, as pefigo counts them: a row once, and a Bill account by its Bills. */
  count: number;
  monthlyIncome: number;
  /** As a positive amount. */
  monthlyExpenses: number;
  /** What is left of a month's income after its expenses: pefigo's Net Income. */
  monthlyLeft: number;
  leftOut: LeftOutLine[];
  unavailable: UnavailableLine[];
}

interface Names {
  account: (id: string) => string;
  event: (id: string | null) => string | undefined;
  category: (id: string | null) => Line["category"];
  today: string;
  /** The Default Currency, which every amount is in. */
  currency: string;
}

function namesOf(h: Household, today: string): Names {
  const { book } = h;
  const accounts = new Map(book.account.map((a) => [a.id, a.name]));
  const events = new Map(book.event.map((e) => [e.id, e.name]));
  const categories = new Map(book.category.map((c) => [c.id, c]));
  return {
    account: (id) => accounts.get(id) || "An account without a name",
    event: (id) => (id === null ? undefined : events.get(id) || "An Event"),
    category: (id) => {
      const category = id === null ? undefined : categories.get(id);
      return category && { name: category.name, paint: paintOf(book.category, category) };
    },
    today,
    currency: defaultCurrency(book),
  };
}

/** The days of a row, where they say why it is as it is. A member of a group always has them: they are what tells the members apart. */
function whenSaid(row: RowShown, today: string, member: boolean): string | undefined {
  const start = row.start === NO_START ? undefined : row.start;
  if (row.state === "inactive" && start !== undefined && start > today) return `Starts ${shortDate(start)}`;
  if (row.state === "inactive" && row.end !== null && row.end <= today) return `Ended ${shortDate(row.end)}`;
  if (member) {
    if (start !== undefined && row.end !== null) return `${shortDate(start)} to ${shortDate(row.end)}`;
    if (start !== undefined) return `From ${shortDate(start)}`;
  }
  return row.end === null ? undefined : `Until ${shortDate(row.end)}`;
}

/** pefigo's HasDifferentAmount: the fixed amount is said too when it is more than 1 from what is charged. */
function configuredSaid(row: RowShown, currency: string): string | undefined {
  if (row.members.length > 0) return undefined;
  if (row.amountType === "percent") return percent(row.percent, 2);
  return Math.abs(row.amountFixed - row.amount) > 1 ? amount(row.amountFixed, currency) : undefined;
}

function hrefOf(t: TemplateShown, group: boolean): string | undefined {
  if (t.source !== null) return sourceHref(t.source);
  return group ? undefined : moneyPlace.transfer(t.id);
}

function lineOf(row: RowShown, names: Names, member: boolean): Line {
  const group = row.members.length > 0;
  return {
    id: row.id,
    name: row.name || "No name",
    state: row.state,
    direction: directionOf(row.from, row.to),
    route: routeSaid(row.from, row.to, names.account),
    amount: row.amount,
    configured: configuredSaid(row, names.currency),
    when: whenSaid(row, names.today, member),
    priority: row.priority,
    once: recurring(row.recurrence) ? undefined : row.recurrence,
    source: row.source?.type,
    event: names.event(row.event),
    category: names.category(row.category),
    href: hrefOf(row, group),
    members: row.members.map((m) => lineOf(m, names, true)),
  };
}

/** Rows next to each other with one recurrence are one section, and so are the ones that are charged once. */
function sectionsOf(rows: readonly RowShown[], names: Names): Section[] {
  const sections: Section[] = [];
  let last: string | undefined;
  for (const row of rows) {
    const key = recurring(row.recurrence) ? row.recurrence : "";
    if (key !== last || sections.length === 0) sections.push({ heading: key === "" ? "Once" : recurrenceSaid(row.recurrence), lines: [] });
    last = key;
    sections.at(-1)!.lines.push(lineOf(row, names, false));
  }
  return sections;
}

/** What a template that the Baseline leaves out would move, in a line. */
function doesSaid(t: TemplateShown, currency: string): string {
  const what = t.amountType === "percent" ? percent(t.percent, 2) : amount(t.amountFixed, currency);
  return `${what}, ${inSentence(recurrenceSaid(t.recurrence))}`;
}

function leftOutLine(t: LeftOut, names: Names): LeftOutLine {
  const event = names.event(t.event);
  return {
    id: t.id,
    name: t.name || "No name",
    route: routeSaid(t.from, t.to, names.account),
    does: doesSaid(t, names.currency),
    why: t.reason === "event" ? `Only if ${event ?? "its Event"} happens` : "Uses an account of an Event that isn’t planned",
    href: hrefOf(t, false),
  };
}

function unavailableLine(u: UnavailableShown, names: Names): UnavailableLine {
  const event = names.event(u.event);
  return { name: u.name || "No name", what: `${u.source.type === "salary" ? "Salary" : "Bill"}${event ? ` of ${event}` : ""}`, reason: u.reason, href: sourceHref(u.source) };
}

/** pefigo's TemplateCount. */
function countOf(rows: readonly RowShown[]): number {
  return rows.reduce((n, row) => n + (row.id.startsWith("bill-account-") ? row.members.length : 1), 0);
}

/** The page of Transfer Templates. It throws when `transferTemplates` does. */
export function listOf(h: Household): Listed {
  const shown = transferTemplates(h);
  const names = namesOf(h, dateOf(h.today));
  return {
    sections: sectionsOf(shown.rows, names),
    count: countOf(shown.rows),
    monthlyIncome: shown.monthlyIncome,
    // pefigo keeps a month's expenses below zero, and its Net Income is the two added up.
    monthlyExpenses: 0 - shown.monthlyExpenses,
    monthlyLeft: shown.monthlyIncome + shown.monthlyExpenses,
    leftOut: shown.leftOut.map((t) => leftOutLine(t, names)),
    unavailable: shown.unavailable.map((u) => unavailableLine(u, names)),
  };
}

/** The row of one stored Transfer Template, wherever in the groups it is, with what it moves today. undefined for one the Baseline leaves out. */
export function rowOf(rows: readonly RowShown[], id: string): RowShown | undefined {
  for (const row of rows) {
    if (row.id === id) return row;
    const member = rowOf(row.members, id);
    if (member) return member;
  }
  return undefined;
}
