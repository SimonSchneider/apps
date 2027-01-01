/**
 * The Transfer Calculator: what to move between the accounts on a day, once
 * every amount that isn't known for certain is entered (pefigo's
 * transfers.go). And Payday, which is the same day with the plan's one
 * change: it always has a result, as an amount that nobody entered counts as
 * what is expected.
 */
import { type Day, dateOf } from "../day.ts";
import { GoRand } from "../engine/gorand.ts";
import { runForecast } from "../engine/run.ts";
import type { TransferInput } from "../engine/types.ts";
import { round } from "../gonum.ts";
import { type Value, fixed } from "../uncertain.ts";
import type { Ways } from "../ways.ts";
import { type Loaded, accountInputs, loadForecast, transferInput } from "./forecast.ts";
import type { Household } from "./household.ts";
import { type Scheduled, charged, chargedOn, scheduleOn } from "./schedule.ts";
import { type SourceShown, sourceShown } from "./templates.ts";
import { compareText } from "./text.ts";

/** Money to move from one account to another. */
export interface Move {
  from: string;
  to: string;
  amount: number;
}

export interface Calculator {
  day: string;
  /** The Transfer Templates charged on the day whose amount is known, in the order they are charged. */
  charged: { id: string; amount: number }[];
  /** Those whose amount has to be entered, with the amount entered or 0: a fixed amount that is uncertain, or worked out, as a Gross Salary's pay. */
  needsAmount: { id: string; amount: number }[];
  /** Whether an amount was entered. Only then are the moves worked out. */
  ready: boolean;
  /** Whether a transfer's amount isn't one number, such as one into an account with an upper limit. It is left out of the moves. */
  incomplete: boolean;
  /** The day's transfers between two accounts, with opposite ones set off against each other, by the accounts' IDs. */
  moves: Move[];
}

/** pefigo's SimplifyTransfers: only those between two different accounts, each pair of accounts in one direction. */
export function simplify(moves: readonly Move[]): Move[] {
  const net = new Map<string, Move>();
  const key = (from: string, to: string) => JSON.stringify([from, to]);
  for (const t of moves) {
    if (t.from === "" || t.to === "" || t.from === t.to) continue;
    const reverseKey = key(t.to, t.from);
    const reverse = net.get(reverseKey);
    if (reverse !== undefined) {
      const amount = reverse.amount - t.amount;
      if (amount > 0) reverse.amount = amount;
      else {
        net.delete(reverseKey);
        if (amount < 0) net.set(key(t.from, t.to), { from: t.from, to: t.to, amount: -amount });
      }
      continue;
    }
    const same = net.get(key(t.from, t.to));
    if (same === undefined) net.set(key(t.from, t.to), { ...t });
    else same.amount += t.amount;
  }
  return [...net.values()].filter((t) => t.amount !== 0).sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to));
}

/**
 * What to move for a day's transfers. Each move is rounded once, after
 * everything between its two accounts is added up, so it is never more than a
 * half from the exact sum. One that rounds to nothing isn't a move.
 */
function movesFor(all: readonly Move[], ways: Ways): Move[] {
  const exact = simplify(all);
  return ways.movesHaveFractions ? exact : exact.map((m) => ({ ...m, amount: round(m.amount) })).filter((m) => m.amount !== 0);
}

/** The Baseline's forecast as loaded once for a Household. It throws when it can't be. */
export function loaded(h: Household): Loaded {
  return h.once("calculator", () => {
    try {
      return loadForecast(h);
    } catch (err) {
      throw new Error(`loading the Forecast: ${(err as Error).message}`);
    }
  });
}

/** Whether a template's amount has to be entered: a fixed one that is uncertain, or worked out, as a Gross Salary's pay. */
const toEnter = (t: Scheduled): boolean => t.template.amountType === "fixed" && t.template.amount!.kind !== "fixed";

/**
 * Charges a day's transfers and nothing else: no forecast is run up to the
 * day. The engine charges by priority and keeps the given order within one.
 * It tells of each transfer it charges, by its place among the given ones.
 */
function chargeDay(f: Loaded, day: Day, transfers: TransferInput[], onCharged: (index: number, from: string, to: string, amount: Value) => void): void {
  const order = transfers.map((input, index) => ({ input, index })).filter(({ input }) => input.enabled);
  order.sort((a, b) => a.input.priority - b.input.priority);
  let next = 0;
  runForecast(
    { start: day, end: day + 1, interval: dateOf(day), accounts: accountInputs(f, day), transfers, ways: f.ways },
    { mode: "redraw", samples: 1, seed: 0, onTransfer: (from, to, _day, amount) => onCharged(order[next++]!.index, from, to, amount) },
    { literal: true, random: () => new GoRand(0) },
  );
}

/**
 * The Transfer Calculator on a day, with the amounts entered by the ID of
 * their Transfer Template. Every account is at its Starting Balance on the
 * day, as in a forecast that starts then. It throws when the Baseline's
 * forecast can't be loaded.
 */
export function transferCalculator(h: Household, day: Day = h.today, entered: Readonly<Record<string, number>> = {}): Calculator {
  const f = loaded(h);
  const known: Scheduled[] = [];
  const needs: Scheduled[] = [];
  let ready = false;
  for (const t of charged(scheduleOn(f.schedule, day), day)) {
    if (toEnter(t)) {
      const amount = Object.hasOwn(entered, t.template.id) ? entered[t.template.id] : undefined;
      if (amount !== undefined) ready = true;
      needs.push({ ...t, amount: amount ?? 0 });
    } else known.push(t);
  }
  let incomplete = false;
  const moves: Move[] = [];
  if (ready) {
    const transfers = [...needs.map((t) => transferInput(t.template, fixed(t.amount))), ...known.map((t) => transferInput(t.template))];
    chargeDay(f, day, transfers, (_index, from, to, amount) => {
      if (amount.kind !== "fixed") incomplete = true;
      else moves.push({ from, to, amount: amount.value });
    });
  }
  const listed = (t: Scheduled) => ({ id: t.template.id, amount: t.amount });
  return { day: dateOf(day), charged: known.map(listed), needsAmount: needs.map(listed), ready, incomplete, moves: movesFor(moves, f.ways) };
}

/** One Transfer Template that is charged on a day, as Payday shows it. */
export interface PaydayTransfer {
  id: string;
  name: string;
  /** null for income. */
  from: string | null;
  /** null for an expense. */
  to: string | null;
  priority: number;
  /**
   * How its amount is known: "fixed" is stored as one number, "percent" is a
   * share of what the from account holds, and "typed" has to be typed in, as
   * it is uncertain or worked out, such as a Gross Salary's pay.
   */
  kind: "fixed" | "percent" | "typed";
  /** The share of a percent one, as a fraction. */
  percent: number;
  /** What the list of Transfer Templates says it moves on this day: the mean of an uncertain amount. */
  expected: number;
  /** What was typed for it, if anything was. */
  entered: number | undefined;
  /** What it moves on this day. null when that isn't one number, as into an account with an upper limit: then no move has it. */
  amount: number | null;
  /** The Salary or the Bill it is made from. null for a stored one. */
  source: SourceShown | null;
}

/** What a day's transfers do to one account. */
export interface AccountDay {
  id: string;
  in: number;
  out: number;
}

export interface Payday {
  day: string;
  /** In the order they are charged: by priority, and within one as the schedule has them. */
  transfers: PaydayTransfer[];
  /** Whether a transfer was left out because its amount isn't one number. */
  incomplete: boolean;
  /** Every account that money comes into or leaves, in the order of the transfers. */
  accounts: AccountDay[];
  /** What to move between the accounts, in whole numbers: the day's transfers between two of them, with opposite ones set off against each other. */
  moves: Move[];
}

const orNull = (id: string): string | null => (id === "" ? null : id);

/**
 * Payday: a day's transfers and the moves to make for them, with the amounts
 * typed by the ID of their Transfer Template. It is the Transfer Calculator's
 * day, charged the same way, with one difference from pefigo: an amount that
 * nobody typed counts as what is expected, where pefigo's calculator has no
 * moves at all until one is entered. It throws when the Baseline's forecast
 * can't be loaded.
 */
export function payday(h: Household, day: Day = h.today, entered: Readonly<Record<string, number>> = {}): Payday {
  const f = loaded(h);
  const list = charged(scheduleOn(f.schedule, day), day);
  const given = (t: Scheduled) => (Object.hasOwn(entered, t.template.id) ? entered[t.template.id] : undefined);
  // As the calculator hands them to the engine: those with a typed amount first.
  const order = [...list.filter(toEnter), ...list.filter((t) => !toEnter(t))];
  const moved = new Map<string, number | null>();
  const all: Move[] = [];
  let incomplete = false;
  chargeDay(
    f,
    day,
    order.map((t) => (toEnter(t) ? transferInput(t.template, fixed(given(t) ?? t.amount)) : transferInput(t.template))),
    (index, from, to, amount) => {
      const id = order[index]!.template.id;
      if (amount.kind !== "fixed") {
        incomplete = true;
        moved.set(id, null);
      } else {
        moved.set(id, amount.value);
        all.push({ from, to, amount: amount.value });
      }
    },
  );
  const transfers = list.map((t): PaydayTransfer => {
    const tt = t.template;
    const amount = moved.get(tt.id);
    return {
      id: tt.id,
      name: tt.name,
      from: orNull(tt.from),
      to: orNull(tt.to),
      priority: tt.priority,
      kind: toEnter(t) ? "typed" : tt.amountType === "percent" ? "percent" : "fixed",
      percent: tt.percent,
      expected: t.amount,
      entered: toEnter(t) ? given(t) : undefined,
      // One of an amount type pefigo doesn't know is never charged.
      amount: amount === undefined ? 0 : amount,
      source: tt.source === undefined ? null : sourceShown(tt.source),
    };
  });
  const accounts = new Map<string, AccountDay>();
  const account = (id: string): AccountDay => {
    let found = accounts.get(id);
    if (found === undefined) accounts.set(id, (found = { id, in: 0, out: 0 }));
    return found;
  };
  for (const t of all) {
    if (t.from !== "") account(t.from).out += t.amount;
    if (t.to !== "") account(t.to).in += t.amount;
  }
  return { day: dateOf(day), transfers, incomplete, accounts: [...accounts.values()], moves: movesFor(all, f.ways) };
}

/** How far a day with transfers is looked for: two years, which has every yearly one. */
const SEARCHED = 2 * 366;

/**
 * The nearest day after a day (or before it, with step -1) on which a
 * Transfer Template is charged. undefined when there is none within two
 * years. It throws as `payday` does.
 */
export function chargedDay(h: Household, from: Day, step: 1 | -1 = 1): Day | undefined {
  const { templates } = loaded(h).schedule;
  for (let day = from + step, tried = 0; tried < SEARCHED; day += step, tried++) {
    if (templates.some((t) => chargedOn(t, day))) return day;
  }
  return undefined;
}
