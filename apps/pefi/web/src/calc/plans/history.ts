/**
 * Balance History: for each Account Type, the sum of its accounts at their
 * latest recorded balances, on every day one was recorded (pefigo's
 * balance_history.go).
 */
import { type Day, parts } from "../day.ts";
import { mean } from "../uncertain.ts";
import type { Household } from "./household.ts";
import { type DayBalance, type Point, balanceOn, pointOf } from "./startups.ts";
import { storedValue } from "./stored.ts";
import { compareNumber, compareText } from "./text.ts";

interface Recorded {
  readonly accountId: string;
  /** "" for Uncategorized. */
  readonly typeId: string;
  readonly day: Day;
  readonly balance: number;
}

/**
 * pefigo's recordedBalances: the balances of every account recorded on or
 * before today, by day. A Startup Share account's own are ignored: it counts
 * at what it is worth on every day another account's balance was recorded.
 */
function recordedBalances(h: Household): Recorded[] {
  const today = h.today;
  const baseline = h.baseline();
  const typeOf = new Map(h.stored.accounts.map((a) => [a.id, a.accountType ?? ""]));
  const recorded: Recorded[] = [];
  const days = new Set<Day>();
  for (const b of h.stored.balances) {
    if (baseline.startupAccounts.has(b.accountId) || b.day > today) continue;
    days.add(b.day);
    recorded.push({ accountId: b.accountId, typeId: typeOf.get(b.accountId) ?? "", day: b.day, balance: mean(storedValue(b.amount)) });
  }
  // As the query has them: by day, Account Type, where none is first, and account.
  recorded.sort((a, b) => compareNumber(a.day, b.day) || compareText(a.typeId, b.typeId) || compareText(a.accountId, b.accountId));
  const snapshotDays = [...days].sort((a, b) => a - b);
  const startupIds = [...baseline.startups.keys()].sort(compareText);
  if (startupIds.length === 0) return recorded;
  const placedType = new Map(baseline.accounts.map((a) => [a.id, a.typeId]));
  for (const id of startupIds) {
    const startup = baseline.startups.get(id)!;
    for (const day of snapshotDays) {
      const balance = balanceOn(startup, day);
      if (balance !== undefined) recorded.push({ accountId: id, typeId: placedType.get(id) ?? "", day, balance });
    }
  }
  return recorded.sort((a, b) => compareNumber(a.day, b.day));
}

/** The Balance History of each Account Type that has recorded balances, by its ID, with Uncategorized under "". */
export type History = Map<string, DayBalance[]>;

/** pefigo's balanceHistory. Each point adds up every account of the Account Type at its latest recorded balance, in the order they were first recorded. */
export function historyOf(h: Household): History {
  return h.once("history", () => {
    const types = new Map<string, { accounts: string[]; latest: Map<string, number>; points: { day: Day; balance: number }[] }>();
    for (const r of recordedBalances(h)) {
      let type = types.get(r.typeId);
      if (type === undefined) types.set(r.typeId, (type = { accounts: [], latest: new Map(), points: [] }));
      if (!type.latest.has(r.accountId)) type.accounts.push(r.accountId);
      type.latest.set(r.accountId, r.balance);
      let sum = 0;
      for (const id of type.accounts) sum += type.latest.get(id)!;
      const last = type.points.at(-1);
      if (last !== undefined && last.day === r.day) last.balance = sum;
      else type.points.push({ day: r.day, balance: sum });
    }
    const history: History = new Map();
    for (const [id, type] of types) history.set(id, type.points);
    return history;
  });
}

/** The days, in order, that any Account Type has a point on. */
export function historyDays(history: History): Day[] {
  const days = new Set<Day>();
  for (const points of history.values()) for (const p of points) days.add(p.day);
  return [...days].sort((a, b) => a - b);
}

/** The balance of an Account Type's points as of each of days, in order: its latest point on or before the day, or 0 before its first. */
export function balancesAsOf(points: readonly DayBalance[] | undefined, days: readonly Day[]): number[] {
  const balances: number[] = [];
  let balance = 0;
  let next = 0;
  for (const day of days) {
    for (; points !== undefined && next < points.length && points[next]!.day <= day; next++) balance = points[next]!.balance;
    balances.push(balance);
  }
  return balances;
}

/** The sum of every Account Type's Balance History, as of each day any of them has a point: the types added up in the order of their IDs. */
export function totalHistory(history: History): DayBalance[] {
  const days = historyDays(history);
  const totals = days.map(() => 0);
  for (const typeId of [...history.keys()].sort(compareText)) {
    for (const [i, balance] of balancesAsOf(history.get(typeId), days).entries()) totals[i]! += balance;
  }
  return days.map((day, i) => ({ day, balance: totals[i]! }));
}

export interface BalanceHistory {
  /** By the ID of the Account Type, with Uncategorized under "". */
  byAccountType: Record<string, Point[]>;
  total: Point[];
}

/** The Balance History up to today. It throws for a recorded balance that can't be read. */
export function balanceHistory(h: Household): BalanceHistory {
  const history = historyOf(h);
  const byAccountType: Record<string, Point[]> = {};
  for (const [id, points] of history) byAccountType[id] = points.map(pointOf);
  return { byAccountType, total: totalHistory(history).map(pointOf) };
}

/** The last day of each period of so many months, so that an unfinished last period shows its latest day. */
function lastPerPeriod(days: readonly Day[], months: number): Day[] {
  const out: Day[] = [];
  let previous = -1;
  for (const day of days) {
    const date = parts(day);
    const period = Math.trunc((date.year * 12 + date.month - 1) / months);
    if (period === previous) out[out.length - 1] = day;
    else out.push(day);
    previous = period;
  }
  return out;
}

/** pefigo's downsampleDates: the days thinned out to periods of 1, 2, 3, 4 or 6 months and then whole years, the shortest that leaves no more than max. */
export function downsample(days: Day[], max: number): Day[] {
  if (days.length <= max || max <= 1) return days;
  for (let months = 1; ; months = months <= 3 ? months + 1 : months === 4 ? 6 : months === 6 ? 12 : months + 12) {
    const out = lastPerPeriod(days, months);
    if (out.length <= max) return out;
  }
}
