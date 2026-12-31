/**
 * The accounts with their current balances, and the Net Worth (pefigo's
 * account.go).
 */
import { type Day, dateOf } from "../day.ts";
import { appliesOn } from "../growth.ts";
import { mean } from "../uncertain.ts";
import { type Loaded, loadForecast, startingBalances } from "./forecast.ts";
import type { Household } from "./household.ts";
import { type PlanAccount, type PlanGrowth, type Plans, everyAccount } from "./place.ts";
import { latestRoundOn, startingBalance } from "./startups.ts";
import { storedValue } from "./stored.ts";

/** An account with what its page shows of it. */
export interface Detailed {
  readonly account: PlanAccount;
  /** Its latest balance, as its mean, or for a Startup Share account without balances what it is worth today. */
  readonly latest: { readonly day: Day; readonly balance: number; readonly byRound?: true } | undefined;
  /** The growth model the Baseline applies today. */
  readonly growth: PlanGrowth | undefined;
  readonly startup: boolean;
}

/** The latest recorded balance of every account that has one, by account. It throws for one that can't be read. */
export function latestBalances(h: Household): Map<string, { day: Day; balance: number }> {
  const latest = new Map<string, { day: Day; balance: number }>();
  const balances = h.stored.balances;
  // By account and day: the last of an account is its latest.
  for (let i = 0; i < balances.length; i++) {
    const b = balances[i]!;
    if (balances[i + 1]?.accountId !== b.accountId) latest.set(b.accountId, { day: b.day, balance: mean(storedValue(b.amount)) });
  }
  return latest;
}

/** pefigo's growthModelsAppliedOn: for each account, the growth model the forecast applies on a day: the one that starts last among those that apply. */
export function growthAppliedOn(plans: Plans, day: Day): Map<string, PlanGrowth> {
  const applied = new Map<string, PlanGrowth>();
  for (const g of plans.growths) {
    const current = applied.get(g.accountId);
    if (appliesOn(g.start, g.end, day) && (current === undefined || g.start >= current.start)) applied.set(g.accountId, g);
  }
  return applied;
}

/** pefigo's ListAccountsDetailed: every account, by name and ID, with its latest balance and the growth model the Baseline applies today. */
export function detailed(h: Household): Detailed[] {
  return h.once("detailed", () => {
    const today = h.today;
    const latest: Map<string, NonNullable<Detailed["latest"]>> = latestBalances(h);
    const baseline = h.baseline();
    for (const [id, startup] of baseline.startups) {
      if (latest.has(id)) continue;
      const round = latestRoundOn(startup, today);
      // Dated on the round that values it.
      if (round !== undefined) latest.set(id, { day: round.day, balance: startingBalance(startup, today), byRound: true });
    }
    const growth = growthAppliedOn(baseline, today);
    return everyAccount(h.stored).map((account) => ({ account, latest: latest.get(account.id), growth: growth.get(account.id), startup: baseline.startupAccounts.has(account.id) }));
  });
}

/** The Baseline's forecast as it is loaded, or why it can't be. */
export function baselineForecast(h: Household): { readonly loaded: Loaded } | { readonly error: string } {
  return h.once("baselineForecast", () => {
    try {
      return { loaded: loadForecast(h) };
    } catch (err) {
      return { error: (err as Error).message };
    }
  });
}

/** Why the Baseline's forecast can't be loaded, such as a Bill Amount in a currency without a rate. null when it can. */
export function forecastError(h: Household): string | null {
  const forecast = baselineForecast(h);
  return "error" in forecast ? forecast.error : null;
}

export interface AccountShown {
  id: string;
  name: string;
  /** false for an account of an unplanned Event. */
  inBaseline: boolean;
  startup: boolean;
  /** The mean of its latest balance, or for a Startup Share account without balances what it is worth today. null without either. */
  balance: number | null;
  balanceDate: string | null;
  /** Whether that is what the rounds of a Startup Share account value it at, dated on the round. With a recorded balance it is the balance, as for any account. */
  byRound: boolean;
  /** The growth model the Baseline applies today. */
  growthId: string | null;
  /** That model's mean rate a year. */
  annualRate: number | null;
  /** The mean of its balance on the Forecast Start. null without a forecast, and for an account the Baseline leaves out. */
  startingBalance: number | null;
}

/** Every account, by name and ID. */
export function accounts(h: Household): AccountShown[] {
  const baseline = h.baseline();
  const forecast = baselineForecast(h);
  const starting = "loaded" in forecast && forecast.loaded.start !== undefined ? startingBalances(forecast.loaded, forecast.loaded.start) : undefined;
  return detailed(h).map((d) => {
    const start = starting?.get(d.account.id);
    return {
      id: d.account.id,
      name: d.account.name,
      inBaseline: !baseline.leftOutAccounts.has(d.account.id),
      startup: d.startup,
      balance: d.latest?.balance ?? null,
      balanceDate: d.latest === undefined ? null : dateOf(d.latest.day),
      byRound: d.latest?.byRound === true,
      growthId: d.growth?.id ?? null,
      annualRate: d.growth === undefined ? null : mean(d.growth.rate),
      startingBalance: start === undefined ? null : mean(start),
    };
  });
}

/** The sum of every account's current balance, with its Assets and its Liabilities, which are a positive amount. */
export interface NetWorth {
  total: number;
  assets: number;
  liabilities: number;
}

/** The sum of what some accounts hold, such as those of one Account Type. An account without a balance holds nothing. */
export function worthOf(balances: readonly (number | undefined)[]): NetWorth {
  const worth = { total: 0, assets: 0, liabilities: 0 };
  for (const balance of balances) {
    if (balance === undefined) continue;
    worth.total += balance;
    if (balance > 0) worth.assets += balance;
    else worth.liabilities -= balance;
  }
  return worth;
}

export function netWorthOf(accounts: readonly Detailed[]): NetWorth {
  return worthOf(accounts.map((a) => a.latest?.balance));
}

export function netWorth(h: Household): NetWorth {
  return netWorthOf(detailed(h));
}
