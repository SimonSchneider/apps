/**
 * What a forecast is run on: the plans with the Events placed, the Transfer
 * Schedule, the Forecast Start and the balances, as pefigo's loadForecast
 * reads them, and the engine's input made from them.
 */
import type { Day } from "../day.ts";
import type { AccountInput, ForecastInput, TransferInput } from "../engine/types.ts";
import type { GrowthModel } from "../growth.ts";
import { type IskParamsFrom, quartersBefore } from "../isk.ts";
import { patternError } from "../pattern.ts";
import { type Value, fixed } from "../uncertain.ts";
import { type Ways, heldUpTo, waysOf } from "../ways.ts";
import type { Household } from "./household.ts";
import type { PlanAccount, Placements, Plans } from "./place.ts";
import { yearlyParamsOf } from "./salaries.ts";
import { type Schedule, checkRecurrences, scheduleOf } from "./schedule.ts";
import { growthOn, startingBalance } from "./startups.ts";
import { storedValue } from "./stored.ts";
import type { Template } from "./template.ts";

/** pefigo's forecast: everything the accounts of a forecast are built from. */
export interface Loaded {
  readonly plans: Plans;
  readonly schedule: Schedule;
  /** The Forecast Start. undefined without a balance: then there is no forecast. */
  readonly start: Day | undefined;
  /** The recorded balances of every placed account but the Startup Share accounts, by account, each by day. */
  readonly balances: Map<string, { day: Day; balance: Value }[]>;
  /** Every placed account's growth models, by account, in the order they apply in. */
  readonly growth: Map<string, GrowthModel[]>;
  readonly isk: IskParamsFrom[];
  /** How the Household counts, for the engine. */
  readonly ways: Ways;
}

/** Why a forecast can't pay out an account's interest, or undefined when it can. */
function cashFlowError(account: PlanAccount): string | undefined {
  if (account.payoutPattern === "") return account.payoutTo === "" ? undefined : "a cash-flow destination needs a cash-flow frequency";
  return patternError("cash-flow frequency", account.payoutPattern);
}

/**
 * pefigo's loadForecast, with the Events placed as placements say: the
 * Baseline's without any. It throws where pefigo fails: a Salary or a Bill
 * that can't be worked out, a recurrence or a payout pattern that isn't a
 * date pattern, Forecast Start Days that aren't one, a balance that can't be
 * read, a growth model of an unknown type.
 */
export function loadForecast(h: Household, placements?: Placements): Loaded {
  const plans = placements === undefined ? h.baseline() : h.placed(placements);
  const schedule = placements === undefined ? h.schedule() : scheduleOf(h, plans);
  checkRecurrences(schedule);
  const start = h.forecastStart();
  const balances = new Map<string, { day: Day; balance: Value }[]>();
  for (const b of h.stored.balances) {
    // A Startup Share account's balance follows from its shares, so the ones recorded on it are ignored.
    if (plans.startupAccounts.has(b.accountId) || plans.leftOutAccounts.has(b.accountId)) continue;
    const entry = { day: b.day, balance: storedValue(b.amount) };
    const list = balances.get(b.accountId);
    if (list === undefined) balances.set(b.accountId, [entry]);
    else list.push(entry);
  }
  const growth = new Map<string, GrowthModel[]>();
  for (const account of plans.accounts) {
    const error = cashFlowError(account);
    if (error !== undefined) throw new Error(`account ${account.id} has invalid cash-flow frequency ${JSON.stringify(account.payoutPattern)}: ${error}`);
    growth.set(account.id, []);
  }
  for (const g of plans.growths) {
    const list = growth.get(g.accountId);
    if (list === undefined) continue;
    if (g.type === "fixed") list.push({ kind: "fixed", start: g.start, end: g.end, annualRate: g.rate });
    else if (g.type === "lognormal") list.push({ kind: "lognormal", start: g.start, end: g.end, annualRate: g.rate, annualVolatility: g.volatility });
    else throw new Error(`loading the growth models: growth model ${g.id} has unknown type ${JSON.stringify(g.type)}`);
  }
  const isk = yearlyParamsOf(h.stored).map((p) => ({ from: p.from, schablonRanta: p.schablonRanta, fribelopp: p.fribelopp }));
  return { plans, schedule, start, balances, growth, isk, ways: waysOf(h.given) };
}

/** The balance of the latest of an account's balances on or before a day as it was recorded, or 0 without one. */
function latestBalance(balances: readonly { day: Day; balance: Value }[] | undefined, day: Day): Value {
  let balance: Value = fixed(0);
  for (const b of balances ?? []) {
    if (b.day > day) break;
    balance = b.balance;
  }
  return balance;
}

/**
 * What an ISK held at the start of the quarters of a forecast's first year
 * that began before the forecast, for the year's tax: its recorded balance as
 * of 1 January, 1 April and so on, which is the latest one on or before that
 * day: what was recorded on the day itself is closer than one from long
 * before. 0 without one. What was paid in before the forecast isn't recorded anywhere, so the
 * first year's deposits are only the forecast's own.
 */
function quarterStarts(balances: readonly { day: Day; balance: Value }[] | undefined, start: Day): { day: Day; balance: Value }[] {
  return quartersBefore(start).map((day) => ({ day, balance: latestBalance(balances, day) }));
}

/** The Starting Balance of every placed account in a forecast that starts on a day, by account. */
export function startingBalances(f: Loaded, day: Day): Map<string, Value> {
  const starting = new Map<string, Value>();
  const held = heldUpTo(f.ways, day);
  for (const account of f.plans.accounts) {
    const startup = f.plans.startups.get(account.id);
    starting.set(account.id, startup === undefined ? latestBalance(f.balances.get(account.id), held) : fixed(startingBalance(startup, held)));
  }
  return starting;
}

/** pefigo's entities: every placed account for a forecast that starts on a day, each at its Starting Balance on that day. */
export function accountInputs(f: Loaded, day: Day): AccountInput[] {
  const starting = startingBalances(f, day);
  return f.plans.accounts.map((account) => {
    const startup = f.plans.startups.get(account.id);
    return {
      id: account.id,
      snapshots: [{ day, balance: starting.get(account.id)! }],
      upperLimit: account.upperLimit === null ? undefined : fixed(account.upperLimit),
      growth: startup === undefined ? { kind: "models", models: f.growth.get(account.id) ?? [] } : growthOn(startup, heldUpTo(f.ways, day)),
      cashFlow: account.payoutPattern !== "" || account.payoutTo !== "" ? { frequency: account.payoutPattern, destinationId: account.payoutTo } : undefined,
      tax: account.isk ? { kind: "isk", params: f.isk, quarterStarts: f.ways.iskByQuarterEnd || startup !== undefined ? undefined : quarterStarts(f.balances.get(account.id), day) } : undefined,
    };
  });
}

/** A template as the engine charges it. One of an amount type pefigo doesn't know is never charged. */
export function transferInput(t: Template, amount: Value | undefined = t.amount): TransferInput {
  const known = t.amountType === "fixed" || t.amountType === "percent";
  return {
    id: t.id,
    fromAccountId: t.from,
    toAccountId: t.to,
    amount: t.amountType === "percent" ? { kind: "percent", percent: t.percent } : { kind: "fixed", amount: amount ?? fixed(0) },
    priority: t.priority,
    recurrence: t.recurrence,
    from: t.start,
    to: t.end,
    enabled: t.enabled && known,
  };
}

/** The engine's input for a forecast from the Forecast Start up to, but not on, end. */
export function forecastInput(f: Loaded, start: Day, end: Day, interval: string): ForecastInput {
  return { start, end, interval, accounts: accountInputs(f, start), transfers: f.schedule.templates.map((t) => transferInput(t)), ways: f.ways };
}
