/**
 * What the accounts that money is spent from should hold after a day's
 * transfers, for Payday to suggest: those that the day fills from another
 * account and that expenses leave, such as one for bills or for a card.
 * Nobody looks these up, and what the plans say is mostly right. What is saved
 * isn't suggested, nor an account that income comes into: what those hold is
 * worth looking up.
 */
import type { Day } from "../day.ts";
import { dateOf } from "../day.ts";
import type { GrowthModel } from "../growth.ts";
import { runForecast } from "../engine/run.ts";
import type { AccountInput, TransferInput } from "../engine/types.ts";
import { round } from "../gonum.ts";
import { type Value, fixed, mean } from "../uncertain.ts";
import { loaded } from "./calculator.ts";
import { type Loaded, accountInputs, transferInput } from "./forecast.ts";
import type { Household } from "./household.ts";
import { chargedOn } from "./schedule.ts";
import { type Template, recurring } from "./template.ts";

/** How long after the day an expense may leave an account for it to be one that money is spent from: every monthly one does. */
const MONTH = 31;

/** The accounts to suggest a balance of on a day. */
function spentFrom(f: Loaded, day: Day): string[] {
  const { templates } = f.schedule;
  const today = templates.filter((t) => chargedOn(t, day));
  const filled = new Set(today.filter((t) => t.from !== "" && t.to !== "" && t.from !== t.to).map((t) => t.to));
  for (const t of today) if (t.from === "") filled.delete(t.to);
  const spends = (t: Template) => {
    if (t.to !== "" || !recurring(t)) return false;
    for (let d = day; d <= day + MONTH; d++) if (chargedOn(t, d)) return true;
    return false;
  };
  const spent = new Set(templates.filter((t) => filled.has(t.from) && spends(t)).map((t) => t.from));
  return f.plans.accounts.map((a) => a.id).filter((id) => spent.has(id) && !f.plans.startupAccounts.has(id));
}

const expected = (v: Value): Value => fixed(mean(v));

/** An account with what is expected of it in place of what is uncertain. */
function certain(account: AccountInput): AccountInput {
  const { growth } = account;
  const models = growth?.kind === "models" ? growth.models.map((m): GrowthModel => ({ kind: "fixed", start: m.start, end: m.end, annualRate: expected(m.annualRate) })) : undefined;
  return { ...account, snapshots: account.snapshots.map((s) => ({ day: s.day, balance: expected(s.balance) })), ...(models && { growth: { kind: "models", models } }) };
}

/** The schedule up to and with a day, where what was typed for the day's own transfers counts on that day. */
function transfersUntil(f: Loaded, day: Day, entered: Readonly<Record<string, number>>): TransferInput[] {
  return f.schedule.templates.flatMap((t) => {
    const input = transferInput(t, t.amount && expected(t.amount));
    const typed = Object.hasOwn(entered, t.id) && t.amountType === "fixed" && t.amount!.kind !== "fixed" ? entered[t.id] : undefined;
    if (typed === undefined || !chargedOn(t, day)) return [input];
    return [
      { ...input, to: day },
      { ...transferInput(t, fixed(typed)), from: day },
    ];
  });
}

/**
 * The balances to suggest for a day, in whole numbers by account. Each is
 * worked out from the last balance that the account had before the day, and
 * everything that is planned since: what was there then has mostly been spent.
 * It throws as `payday` does.
 */
export function suggestedBalances(h: Household, day: Day = h.today, entered: Readonly<Record<string, number>> = {}): Map<string, number> {
  const f = loaded(h);
  const suggested = new Map<string, number>();
  const accounts = spentFrom(f, day);
  if (accounts.length === 0) return suggested;
  const last = (ids: Iterable<string>): Day | undefined => {
    let latest: Day | undefined;
    for (const id of ids) for (const b of f.balances.get(id) ?? []) if (b.day < day && (latest === undefined || b.day > latest)) latest = b.day;
    return latest;
  };
  // An account without a balance has nothing since the last one of any account.
  const latest = last(f.balances.keys()) ?? day - 1;
  const starts = new Map<Day, string[]>();
  for (const id of accounts) {
    const start = (last([id]) ?? latest) + 1;
    starts.set(start, [...(starts.get(start) ?? []), id]);
  }
  const transfers = transfersUntil(f, day, entered);
  for (const [start, ids] of starts) {
    const result = runForecast({ start, end: day + 1, interval: dateOf(day), accounts: accountInputs(f, start).map(certain), transfers, ways: f.ways }, { mode: "paths", samples: 1, seed: 0 });
    for (const id of ids) suggested.set(id, round(result.series.find((s) => s.id === id)!.mean[0]!));
  }
  return suggested;
}
