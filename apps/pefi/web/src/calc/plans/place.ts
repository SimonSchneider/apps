/**
 * Event placement: the stored entries with the Events placed at dates, or
 * left out (pefigo's event_placement.go). Without placements it is the
 * Baseline: every planned Event at its own date, and the others left out.
 */
import type { Row } from "platform/sync/store.ts";
import type { Day } from "../day.ts";
import type { Value } from "../uncertain.ts";
import { type Stored, dayOrZero, placedRecurrence, storedDay, storedEnd, storedValue } from "./stored.ts";
import { type Template, firstEnd } from "./template.ts";
import { byDayAndId, compareNumber, compareText } from "./text.ts";
import type { End, PlacedEvent, Placements, PlanAccount, PlanBill, PlanGrowth, PlanSalary, Plans, Round, ShareChange, Startup } from "./placed.ts";

// The types of the plans, for those that read them from here.
export type * from "./placed.ts";

/** Whether a template moves money from or to an account that is left out, which leaves it out too. */
export function usesLeftOutAccount(p: Plans, t: Template): boolean {
  return p.leftOutAccounts.has(t.from) || p.leftOutAccounts.has(t.to);
}

export function eventsOf(stored: Stored): PlacedEvent[] {
  return stored.events.map((e) => ({ id: e.id, name: e.name, day: dayOrZero(e.date), planned: !e.unplanned }));
}

/** pefigo's asStored: every Event at its own date, planned or not. */
export function atOwnDates(events: readonly PlacedEvent[]): Placements {
  return Object.fromEntries(events.map((e) => [e.id, e.day]));
}

/** What placing needs to know of the Forecast Start, which only a share change with a Cash Account asks for. */
export interface StartKnown {
  /** The last day that is in what the forecast starts from (`heldUpTo`). undefined without a forecast. */
  readonly held: Day | undefined;
}

/** pefigo's placeEntries. */
export function place(stored: Stored, events: readonly PlacedEvent[], placements: Placements | undefined, forecastStart: StartKnown): Plans {
  const own = new Map<string, Day>();
  const at = new Map<string, Day>();
  const placedEvents: PlacedEvent[] = [];
  for (const ev of events) {
    own.set(ev.id, ev.day);
    const given = placements === undefined ? undefined : placements[ev.id];
    const day = given === undefined ? (ev.planned ? ev.day : null) : given;
    if (day === null) continue;
    at.set(ev.id, day);
    placedEvents.push({ ...ev, day });
  }
  /** Where the entries of an Event are placed: at day 0 without an Event, and undefined when the Event is left out. */
  const placed = (eventId: string | null): Day | undefined => (eventId === null ? 0 : at.get(eventId));
  const ownDay = (eventId: string | null): Day => (eventId === null ? 0 : (own.get(eventId) ?? 0));

  const leftOutAccounts = new Set<string>();
  const accounts: PlanAccount[] = [];
  for (const row of stored.accounts) {
    if (placed(row.event) === undefined) {
      leftOutAccounts.add(row.id);
      continue;
    }
    accounts.push(accountOf(row));
  }
  // Interest paid out to a left-out account stays in its own account, as without a destination.
  accounts.forEach((account, i) => {
    if (leftOutAccounts.has(account.payoutTo)) accounts[i] = { ...account, payoutTo: "" };
  });

  const growths: PlanGrowth[] = [];
  for (const row of stored.growths) {
    const day = placed(row.event);
    if (day === undefined || leftOutAccounts.has(row.account ?? "")) continue;
    growths.push(growthOf(row, day));
  }
  growths.sort(compareGrowths);

  const { templates, leftOutTemplates } = placeTransfers(stored, placed, ownDay, own, leftOutAccounts);
  const { startupAccounts, startups } = placeStartups(stored, placed, leftOutAccounts, forecastStart);
  return {
    events: placedEvents,
    accounts,
    growths,
    templates,
    leftOutTemplates,
    leftOutAccounts,
    salaries: placeSalaries(stored, placed),
    bills: placeBills(stored, placed),
    startupAccounts,
    startups,
  };
}

function accountOf(row: Row<"account">): PlanAccount {
  return {
    id: row.id,
    name: row.name,
    upperLimit: row.upperLimit,
    payoutPattern: row.payoutPattern,
    payoutTo: row.payoutTo ?? "",
    typeId: row.accountType ?? "",
    categoryId: row.category,
    isk: row.isk,
    eventId: row.event ?? "",
  };
}

/** Every account as it is stored, by name and ID, whether its Event is placed or not. */
export function everyAccount(stored: Stored): PlanAccount[] {
  return stored.accounts.map(accountOf);
}

function decoded(what: string, text: string): Value {
  try {
    return storedValue(text);
  } catch (err) {
    throw new Error(`decoding ${what}: ${(err as Error).message}`);
  }
}

/** A stored growth model with its Event at a day. */
export function growthOf(row: Row<"growth">, at: Day): PlanGrowth {
  const inEvent = row.event !== null;
  return {
    id: row.id,
    accountId: row.account ?? "",
    type: row.model,
    rate: decoded("annual growth rate", row.rate),
    volatility: decoded("annual volatility", row.volatility),
    start: at + storedDay(inEvent, row.start, row.startOffset),
    end: plus(at, storedEnd(inEvent, row.end, row.endOffset)),
    eventId: row.event ?? "",
  };
}

const plus = (at: Day, stored: number | null): Day | null => (stored === null ? null : at + stored);

/** By Start Date, then ID: the order the forecast applies them in, where the last that applies on a day wins. */
export function compareGrowths(a: PlanGrowth, b: PlanGrowth): number {
  return compareNumber(a.start, b.start) || compareText(a.id, b.id);
}

/** A stored Transfer Template with its Event at a day, without its Ends. */
function templateOf(row: Row<"transfer">, at: Day): Template {
  return {
    id: row.id,
    name: row.name,
    from: row.from ?? "",
    to: row.to ?? "",
    amountType: row.amountType,
    amount: decoded("amount fixed", row.amount),
    percent: row.percent ?? 0,
    priority: row.priority ?? 0,
    recurrence: placedRecurrence(row, at),
    start: at + storedDay(row.event !== null, row.start, row.startOffset),
    end: null,
    enabled: !row.disabled,
    categoryId: row.category,
    eventId: row.event ?? "",
    source: undefined,
  };
}

/**
 * pefigo's placeTransferTemplates. A template ends at the earliest of its
 * Ends whose own Events are placed. A left-out one shows what it would do
 * with its Event planned: the Ends in its own Event count too.
 */
function placeTransfers(stored: Stored, placed: (eventId: string | null) => Day | undefined, ownDay: (eventId: string | null) => Day, own: Map<string, Day>, leftOutAccounts: Set<string>): { templates: Template[]; leftOutTemplates: Template[] } {
  const templates: Template[] = [];
  const leftOutTemplates: Template[] = [];
  /** The Event of each left-out template, by ID. */
  const leftOut = new Map<string, string | null>();
  for (const row of stored.transfers) {
    let day = placed(row.event);
    const out = day === undefined || leftOutAccounts.has(row.from ?? "") || leftOutAccounts.has(row.to ?? "");
    if (out) {
      leftOut.set(row.id, row.event);
      day = ownDay(row.event);
    }
    (out ? leftOutTemplates : templates).push(templateOf(row, day!));
  }
  const ends = new Map<string, Day[]>();
  for (const row of stored.transferEnds) {
    let day = placed(row.event);
    const owner = row.transfer ?? "";
    const event = leftOut.get(owner);
    if (event != null && row.event === event) day = own.get(event) ?? 0;
    if (day === undefined) continue;
    const list = ends.get(owner);
    const end = day + storedDay(row.event !== null, row.date, row.offset);
    if (list === undefined) ends.set(owner, [end]);
    else list.push(end);
  }
  const ended = (t: Template): Template => ({ ...t, end: firstEnd(ends.get(t.id) ?? []) });
  return { templates: templates.map(ended), leftOutTemplates: leftOutTemplates.map(ended) };
}

/**
 * pefigo's placeOwners: the Salaries or Bills whose Events are placed, and a
 * way for a part to find the placed one it belongs to, with the day its own
 * dates are stored after. undefined when either is left out.
 */
function owners<R extends { id: string; event: string | null }, O>(rows: readonly R[], placed: (eventId: string | null) => Day | undefined, make: (row: R, at: Day) => O): { list: O[]; part: (ownerId: string | null, eventId: string | null) => { owner: O; day: Day } | undefined } {
  const index = new Map<string, O>();
  const list: O[] = [];
  for (const row of rows) {
    const day = placed(row.event);
    if (day === undefined) continue;
    const owner = make(row, day);
    index.set(row.id, owner);
    list.push(owner);
  }
  return {
    list,
    part: (ownerId, eventId) => {
      const owner = index.get(ownerId ?? "");
      const day = placed(eventId);
      return owner === undefined || day === undefined ? undefined : { owner, day };
    },
  };
}

const endOf = (row: { id: string; date: string; offset: number | null; event: string | null }, at: Day): End => ({ id: row.id, day: at + storedDay(row.event !== null, row.date, row.offset), eventId: row.event ?? "" });

/** pefigo's placeSalaries: a part an Event adds to a Salary outside it is left out with that Event alone. */
function placeSalaries(stored: Stored, placed: (eventId: string | null) => Day | undefined): PlanSalary[] {
  const { list, part } = owners(
    stored.salaries,
    placed,
    (row, at): PlanSalary => ({
      id: row.id,
      name: row.name,
      to: row.to ?? "",
      pension: row.pension ?? "",
      priority: row.priority ?? 0,
      recurrence: placedRecurrence(row, at),
      categoryId: row.category,
      enabled: !row.disabled,
      kommun: row.kommun,
      forsamling: row.forsamling,
      church: row.church,
      gross: row.gross,
      eventId: row.event ?? "",
      amounts: [],
      adjustments: [],
      partialLeaves: [],
      fullLeaves: [],
      ends: [],
    }),
  );
  for (const row of stored.salaryAmounts) {
    const p = part(row.salary, row.event);
    if (p) p.owner.amounts.push({ id: row.id, value: decoded("salary amount", row.amount), start: p.day + storedDay(row.event !== null, row.start, row.startOffset), eventId: row.event ?? "" });
  }
  for (const row of stored.salaryAdjustments) {
    const p = part(row.salary, row.event);
    if (p) {
      p.owner.adjustments.push({
        id: row.id,
        from: p.day + storedDay(row.event !== null, row.start, row.startOffset),
        vacationDays: row.vacationDays ?? 0,
        sickDays: row.sickDays ?? 0,
        sickOccasions: row.sickOccasions ?? 0,
        vabDays: row.vabDays ?? 0,
        eventId: row.event ?? "",
      });
    }
  }
  for (const row of stored.partialLeaves) {
    const p = part(row.salary, row.event);
    if (p) {
      const inEvent = row.event !== null;
      p.owner.partialLeaves.push({
        id: row.id,
        start: p.day + storedDay(inEvent, row.start, row.startOffset),
        end: p.day + storedDay(inEvent, row.end, row.endOffset),
        sjukDays: row.sjukDays ?? 0,
        lagstaDays: row.lagstaDays ?? 0,
        skippedDays: row.skippedDays ?? 0,
        eventId: row.event ?? "",
      });
    }
  }
  for (const row of stored.fullLeaves) {
    const p = part(row.salary, row.event);
    if (p) {
      const inEvent = row.event !== null;
      p.owner.fullLeaves.push({ id: row.id, start: p.day + storedDay(inEvent, row.start, row.startOffset), end: p.day + storedDay(inEvent, row.end, row.endOffset), sjukDaysPerWeek: row.sjukDaysPerWeek ?? 0, eventId: row.event ?? "" });
    }
  }
  for (const row of stored.salaryEnds) {
    const p = part(row.salary, row.event);
    if (p) p.owner.ends.push(endOf(row, p.day));
  }
  for (const salary of list) {
    salary.amounts.sort(byDayAndId((a) => a.start));
    salary.adjustments.sort(byDayAndId((a) => a.from));
    salary.partialLeaves.sort(byDayAndId((l) => l.start));
    salary.fullLeaves.sort(byDayAndId((l) => l.start));
    salary.ends.sort(byDayAndId((e) => e.day));
  }
  return list;
}

/** pefigo's placeBills. A Bill Amount isn't converted to the Default Currency yet. */
function placeBills(stored: Stored, placed: (eventId: string | null) => Day | undefined): PlanBill[] {
  const { list, part } = owners(
    stored.bills,
    placed,
    (row): PlanBill => ({ id: row.id, billAccountId: row.billAccount ?? "", name: row.name, categoryId: row.category, enabled: !row.disabled, eventId: row.event ?? "", amounts: [], ends: [] }),
  );
  for (const row of stored.billAmounts) {
    const p = part(row.bill, row.event);
    if (!p) continue;
    const inEvent = row.event !== null;
    p.owner.amounts.push({
      id: row.id,
      value: decoded("bill amount", row.amount),
      period: row.period,
      currency: row.currency,
      start: p.day + storedDay(inEvent, row.start, row.startOffset),
      end: plus(p.day, storedEnd(inEvent, row.end, row.endOffset)),
      eventId: row.event ?? "",
      rate: 0,
    });
  }
  for (const row of stored.billEnds) {
    const p = part(row.bill, row.event);
    if (p) p.owner.ends.push(endOf(row, p.day));
  }
  for (const bill of list) {
    bill.amounts.sort(byDayAndId((a) => a.start));
    bill.ends.sort(byDayAndId((e) => e.day));
  }
  return list;
}

/** pefigo's defaults for a Startup Share account, for one that was made without them. */
const DEFAULT_TAX_RATE = 0.15;
const DEFAULT_DISCOUNT = 0.5;

/**
 * pefigo's placeStartupShares. An option paid from a left-out account is left
 * out with it. So is a share change whose Cash Account is left out, if it is
 * after what the forecast starts from. One before that is in the balances
 * already, so its Cash Account plays no part and it stays.
 */
function placeStartups(stored: Stored, placed: (eventId: string | null) => Day | undefined, leftOutAccounts: Set<string>, forecastStart: StartKnown): { startupAccounts: Set<string>; startups: Map<string, Startup> } {
  const startupAccounts = new Set<string>();
  const startups = new Map<string, Startup>();
  for (const row of stored.startups) {
    startupAccounts.add(row.id);
    if (!leftOutAccounts.has(row.id)) startups.set(row.id, { accountId: row.id, taxRate: row.taxRate ?? DEFAULT_TAX_RATE, discount: row.valuationDiscount ?? DEFAULT_DISCOUNT, rounds: [], changes: [], options: [] });
  }
  for (const row of stored.rounds) {
    const day = placed(row.event);
    const startup = startups.get(row.account ?? "");
    if (day === undefined || startup === undefined) continue;
    startup.rounds.push({ id: row.id, day: day + storedDay(row.event !== null, row.date, row.offset), valuation: row.valuation ?? 0, shares: row.shares ?? 0, investment: row.investment ?? 0, savedAt: row.savedAt ?? 0 });
  }
  for (const row of stored.shareChanges) {
    const day = placed(row.event);
    const startup = startups.get(row.account ?? "");
    if (day === undefined || startup === undefined) continue;
    const change: ShareChange = { id: row.id, day: day + storedDay(row.event !== null, row.date, row.offset), madeAt: row.createdAt ?? 0, shares: row.shares ?? 0, price: row.price ?? 0, cashId: row.cash ?? "" };
    if (leftOutAccounts.has(change.cashId) && forecastStart.held !== undefined && change.day > forecastStart.held) continue;
    startup.changes.push(change);
  }
  for (const row of stored.options) {
    const startup = startups.get(row.account ?? "");
    if (startup === undefined || leftOutAccounts.has(row.source ?? "")) continue;
    startup.options.push({ id: row.id, sourceId: row.source ?? "", shares: row.shares ?? 0, strike: row.strike ?? 0, end: dayOrZero(row.end) });
  }
  for (const startup of startups.values()) {
    startup.rounds.sort(compareRounds);
    startup.changes.sort(compareChanges);
  }
  return { startupAccounts, startups };
}

/**
 * The order share changes apply in: by day, and of several on one day the one
 * made first, then by ID. pefigo keeps one per account and stored day, and
 * orders the few that an Event can still bring to one day by ID alone.
 */
export function compareChanges(a: ShareChange, b: ShareChange): number {
  return compareNumber(a.day, b.day) || compareNumber(a.madeAt, b.madeAt) || compareText(a.id, b.id);
}

/** By date, then by when they were last saved, then by ID. Of several rounds on one day, the one saved last applies. */
export function compareRounds(a: Round, b: Round): number {
  return compareNumber(a.day, b.day) || compareNumber(a.savedAt, b.savedAt) || compareText(a.id, b.id);
}
