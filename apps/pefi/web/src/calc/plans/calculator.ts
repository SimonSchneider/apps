/**
 * The Transfer Calculator: what to move between the accounts on a day, once
 * every amount that isn't known for certain is entered (pefigo's
 * transfers.go).
 */
import { type Day, dateOf } from "../day.ts";
import { GoRand } from "../engine/gorand.ts";
import { runForecast } from "../engine/run.ts";
import { fixed } from "../uncertain.ts";
import { accountInputs, loadForecast, transferInput } from "./forecast.ts";
import type { Household } from "./household.ts";
import { type Scheduled, charged, scheduleOn } from "./schedule.ts";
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
 * The Transfer Calculator on a day, with the amounts entered by the ID of
 * their Transfer Template. Every account is at its Starting Balance on the
 * day, as in a forecast that starts then. It throws when the Baseline's
 * forecast can't be loaded.
 */
export function transferCalculator(h: Household, day: Day = h.today, entered: Readonly<Record<string, number>> = {}): Calculator {
  let f;
  try {
    f = loadForecast(h);
  } catch (err) {
    throw new Error(`loading the Forecast: ${(err as Error).message}`);
  }
  const known: Scheduled[] = [];
  const needs: Scheduled[] = [];
  let ready = false;
  for (const t of charged(scheduleOn(f.schedule, day), day)) {
    if (t.template.amountType === "fixed" && t.template.amount!.kind !== "fixed") {
      const amount = Object.hasOwn(entered, t.template.id) ? entered[t.template.id] : undefined;
      if (amount !== undefined) ready = true;
      needs.push({ ...t, amount: amount ?? 0 });
    } else known.push(t);
  }
  let incomplete = false;
  const moves: Move[] = [];
  if (ready) {
    const transfers = [...needs.map((t) => transferInput(t.template, fixed(t.amount))), ...known.map((t) => transferInput(t.template))];
    // Only the day's transfers are charged: no forecast is run up to the day.
    runForecast(
      { start: day, end: day + 1, interval: dateOf(day), accounts: accountInputs(f, day), transfers },
      {
        mode: "redraw",
        samples: 1,
        seed: 0,
        onTransfer: (from, to, _day, amount) => {
          if (amount.kind !== "fixed") incomplete = true;
          else moves.push({ from, to, amount: amount.value });
        },
      },
      { literal: true, random: () => new GoRand(0) },
    );
  }
  const listed = (t: Scheduled) => ({ id: t.template.id, amount: t.amount });
  return { day: dateOf(day), charged: known.map(listed), needsAmount: needs.map(listed), ready, incomplete, moves: simplify(moves) };
}
