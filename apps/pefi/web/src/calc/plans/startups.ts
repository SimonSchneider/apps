/**
 * Startup Share accounts outside a forecast: what one holds and is worth on a
 * day, by the investment round that values it then and the share changes up
 * to then (pefigo's startup_shares.go).
 */
import { type Day, dateOf } from "../day.ts";
import { StartupGrowth } from "../engine/startup.ts";
import type { StartupGrowthInput } from "../engine/types.ts";
import { StartupShares, postMoney, shareBalance, shareState } from "../shares.ts";
import { fixed, mean } from "../uncertain.ts";
import { goConfigOnDemand } from "./config.ts";
import type { Household } from "./household.ts";
import type { Round, Startup } from "./place.ts";

const values = (round: Round): boolean => round.shares > 0 && round.valuation > 0;

/**
 * The round that values the account on a day: the latest on or before it
 * with shares and a price per share. A round without them values nothing,
 * so it never hides another.
 */
export function latestRoundOn(startup: Startup, day: Day): Round | undefined {
  let latest: Round | undefined;
  for (const round of startup.rounds) {
    if (round.day > day) break;
    if (values(round)) latest = round;
  }
  return latest;
}

const after = (round: Round) => postMoney({ valuation: round.valuation, preMoneyShares: round.shares, investment: round.investment });

function holding(startup: Startup, day: Day) {
  return shareState(
    startup.changes.map((c) => ({ date: c.day, deltaShares: c.shares, totalPrice: c.price })),
    day,
  );
}

/**
 * pefigo's growthOn: the account in a forecast that starts on a day. It holds
 * the shares of that day, valued by the round of that day, and changes with
 * the later rounds and share changes and with the options on their End Dates.
 */
export function growthOn(startup: Startup, day: Day): StartupGrowthInput {
  const held = holding(startup, day);
  const round = latestRoundOn(startup, day);
  const valued = round === undefined ? { valuation: 0, shares: 0 } : after(round);
  return {
    kind: "startup",
    totalShares: fixed(valued.shares),
    ownedShares: fixed(held.ownedShares),
    valuation: fixed(valued.valuation),
    taxRate: fixed(startup.taxRate),
    discountFactor: fixed(startup.discount),
    purchasePricePerShare: fixed(held.purchasePricePerShare),
    // What is dated on or before the day is in the shares of the day already.
    rounds: startup.rounds.filter((r) => r.day > day && values(r)).map((r) => ({ day: r.day, preMoneyValuation: fixed(r.valuation), preMoneyShares: fixed(r.shares), investment: fixed(r.investment) })),
    shareChanges: startup.changes.filter((c) => c.day > day).map((c) => ({ day: c.day, deltaShares: fixed(c.shares), totalPrice: fixed(c.price), cashAccountId: c.cashId })),
    options: startup.options.map((o) => ({ day: o.end, strikePricePerShare: fixed(o.strike), numShares: fixed(o.shares), sourceAccountId: o.sourceId })),
  };
}

/** The balance a forecast that starts on a day starts the account at: 0 without a round that values it. */
export function startingBalance(startup: Startup, day: Day): number {
  // Every value is fixed, so nothing is drawn.
  return mean(new StartupGrowth(growthOn(startup, day)).balance(goConfigOnDemand(0, 1)));
}

export interface DayBalance {
  readonly day: Day;
  readonly balance: number;
}

/**
 * pefigo's history: the account's balance on each day a round or a share
 * change is dated, from the first day it has shares to value. In a forecast,
 * which starts on start, it leaves out the days from start on and ends with
 * the balance on start.
 */
export function startupHistory(startup: Startup, start: Day | undefined): DayBalance[] {
  const days = [...new Set([...startup.rounds.map((r) => r.day), ...startup.changes.map((c) => c.day)])].sort((a, b) => a - b);
  const history: DayBalance[] = [];
  for (const day of days) {
    if (start !== undefined && day >= start) break;
    if (latestRoundOn(startup, day) === undefined) continue;
    if (history.length > 0 || holding(startup, day).ownedShares !== 0) history.push({ day, balance: startingBalance(startup, day) });
  }
  if (start !== undefined) history.push({ day: start, balance: startingBalance(startup, start) });
  return history;
}

/** pefigo's balanceOn: what the account is worth on a day, or undefined without a round that values it. */
export function balanceOn(startup: Startup, day: Day): number | undefined {
  const round = latestRoundOn(startup, day);
  if (round === undefined) return undefined;
  const valued = after(round);
  return shareBalance(valued.valuation, holding(startup, day), startup.taxRate, valued.shares, startup.discount);
}

/** What a Startup Share account holds today, as its page shows it. */
export interface StartupShown {
  accountId: string;
  /** The shares of its share changes up to today. */
  sharesOwned: number;
  /** The shares in total after the round that values it today. 0 without one. */
  totalShares: number;
  avgPurchasePricePerShare: number;
  /** What the Baseline values it at today. null without a round that values it, and for an account the Baseline leaves out. */
  balance: number | null;
}

/**
 * Every Startup Share account, by name and ID. What one holds is as the plans
 * of its Event show it: the Baseline's, or for an account of an unplanned
 * Event, the Baseline with that Event planned.
 */
export function startupShares(h: Household): StartupShown[] {
  const today = h.today;
  const baseline = h.baseline();
  return h.stored.accounts
    .filter((a) => a.startup)
    .map((account) => {
      const shown = h.shownBy(account.event ?? "").plans.startups.get(account.id);
      const held = shown === undefined ? { ownedShares: 0, purchasePricePerShare: 0 } : holding(shown, today);
      const round = shown === undefined ? undefined : latestRoundOn(shown, today);
      const inBaseline = baseline.startups.get(account.id);
      return {
        accountId: account.id,
        sharesOwned: held.ownedShares,
        totalShares: round === undefined ? 0 : after(round).shares,
        avgPurchasePricePerShare: held.purchasePricePerShare,
        balance: (inBaseline && balanceOn(inBaseline, today)) ?? null,
      };
    });
}

/** What follows from a round: the company after it, and what one share then costs. */
export interface AfterRound {
  /** The valuation with the investment in it. */
  valuation: number;
  /** Every share after the round. */
  shares: number;
  /** What a share is worth then, before the discount. 0 for a round that values nothing. */
  pricePerShare: number;
  /** pefigo's hasSharesAndPrice: a round without shares or without a valuation values nothing, and never hides another. */
  values: boolean;
}

/** A round as it is stored, where nothing typed yet is null. */
export function afterRound(round: { valuation: number | null; shares: number | null; investment: number | null }): AfterRound {
  const [valuation, shares, investment] = [round.valuation ?? 0, round.shares ?? 0, round.investment ?? 0];
  const valued = postMoney({ valuation, preMoneyShares: shares, investment });
  const has = shares > 0 && valuation > 0;
  return { ...valued, pricePerShare: has ? new StartupShares({ totalShares: valued.shares, valuation: valued.valuation }).pricePerShare() : 0, values: has };
}

/** What the shares owned come to today, step by step from the price of one. */
export interface StartupValued {
  /** The round that values the account today, and the day it is on. */
  roundId: string;
  roundDate: string;
  pricePerShare: number;
  /** The shares owned at that price. */
  atPrice: number;
  afterDiscount: number;
  /** Less the tax on the gain over what the shares cost: the account's balance. */
  afterTax: number;
}

/**
 * A Startup Share account's value today in steps, as the plans of its Event
 * show it: the Baseline's, or for an account of an unplanned Event the
 * Baseline with that Event planned. undefined without a round that values it
 * today. It throws where the plans can't be placed.
 */
export function startupValued(h: Household, accountId: string): StartupValued | undefined {
  const account = h.stored.accounts.find((a) => a.id === accountId);
  const startup = account && h.shownBy(account.event ?? "").plans.startups.get(accountId);
  const round = startup && latestRoundOn(startup, h.today);
  if (!startup || !round) return undefined;
  const valued = after(round);
  const held = holding(startup, h.today);
  // The same rule three times: without discount and tax, with the discount, and with both.
  const worth = (taxRate: number, discount: number) => shareBalance(valued.valuation, held, taxRate, valued.shares, discount);
  return {
    roundId: round.id,
    roundDate: dateOf(round.day),
    pricePerShare: new StartupShares({ totalShares: valued.shares, valuation: valued.valuation }).pricePerShare(),
    atPrice: worth(0, 1),
    afterDiscount: worth(0, startup.discount),
    afterTax: worth(startup.taxRate, startup.discount),
  };
}

/**
 * What a Startup Share account was worth on each day one of its rounds or
 * share changes is dated, as the Baseline's forecast shows it before its
 * points: up to the Forecast Start, and ending with what it is worth then.
 * Without a Forecast Start, all of them. Empty for an account the Baseline
 * leaves out.
 */
export function startupSharesHistory(h: Household, accountId: string): Point[] {
  const startup = h.baseline().startups.get(accountId);
  return startup === undefined ? [] : startupHistory(startup, h.forecastStart()).map(pointOf);
}

/** A balance on a date. */
export interface Point {
  date: string;
  balance: number;
}

export const pointOf = (p: DayBalance): Point => ({ date: dateOf(p.day), balance: p.balance });
