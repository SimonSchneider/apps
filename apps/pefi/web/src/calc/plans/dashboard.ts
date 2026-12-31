/**
 * The dashboard: the Net Worth, the accounts by Account Type, and the Balance
 * History as bars (pefigo's dashboard.go).
 */
import { dateOf } from "../day.ts";
import { type NetWorth, detailed, netWorthOf } from "./accounts.ts";
import { type Budget, NO_COLOR, budget, rounded } from "./budget.ts";
import { balancesAsOf, downsample, historyDays, historyOf } from "./history.ts";
import type { Household } from "./household.ts";
import { compareNumber, compareText } from "./text.ts";

/** How many bars the Balance History has at most. */
const MAX_BARS = 24;

/** The name of the group of the accounts without an Account Type. */
export const UNCATEGORIZED = "Uncategorized";

export interface AccountTypeGroup {
  accountTypeId: string;
  name: string;
  color: string;
  /** The sum of its accounts' current balances. */
  totalBalance: number;
  /** By name and ID. */
  accountIds: string[];
  /** The accounts as a chart shows them, to two decimals. Empty for a group whose total is 0, which the chart leaves out. */
  chart: { name: string; balance: number }[];
}

/**
 * The accounts by Account Type, the largest total first. Accounts without
 * an Account Type are in no group, and neither is a type without accounts.
 */
export function accountTypeGroups(h: Household): AccountTypeGroup[] {
  const groups = new Map<string, AccountTypeGroup>();
  for (const type of h.stored.accountTypes) groups.set(type.id, { accountTypeId: type.id, name: type.name, color: type.color === "" ? NO_COLOR : type.color, totalBalance: 0, accountIds: [], chart: [] });
  for (const d of detailed(h)) {
    const group = groups.get(d.account.typeId);
    if (group === undefined) continue;
    group.accountIds.push(d.account.id);
    group.chart.push({ name: d.account.name, balance: d.latest === undefined ? 0 : rounded(d.latest.balance) });
    if (d.latest !== undefined) group.totalBalance += d.latest.balance;
  }
  // pefigo leaves the order of equal totals to chance. Here they are by ID.
  const used = [...groups.values()].filter((g) => g.accountIds.length > 0).sort((a, b) => compareNumber(b.totalBalance, a.totalBalance) || compareText(a.accountTypeId, b.accountTypeId));
  for (const group of used) if (group.totalBalance === 0) group.chart = [];
  return used;
}

export interface HistoryChart {
  /** The day of each bar. */
  dates: string[];
  /** One for each Account Type with a balance on any bar, by name, and Uncategorized last. */
  series: { accountTypeId: string; name: string; color: string; data: number[] }[];
}

/** The Balance History as bars: its days thinned out, with every Account Type at its balance as of each bar's day, to two decimals. */
export function balanceHistoryChart(h: Household): HistoryChart {
  const history = historyOf(h);
  const days = downsample(historyDays(history), MAX_BARS);
  const series: HistoryChart["series"] = [];
  for (const type of [...h.stored.accountTypes, { id: "", name: UNCATEGORIZED, color: NO_COLOR }]) {
    const balances = balancesAsOf(history.get(type.id), days);
    if (balances.every((v) => v === 0)) continue;
    series.push({ accountTypeId: type.id, name: type.name, color: type.color === "" ? NO_COLOR : type.color, data: balances.map(rounded) });
  }
  return { dates: days.map(dateOf), series };
}

export interface Dashboard {
  netWorth: NetWorth;
  budget: Budget;
  accountTypeGroups: AccountTypeGroup[];
  balanceHistoryChart: HistoryChart;
  /** Whether there's a Special Date, which the Dashboard Forecast runs up to. */
  hasSpecialDates: boolean;
}

/** Everything on the dashboard but its forecast. Like pefigo's, it throws when the Budget can't be worked out. */
export function dashboard(h: Household): Dashboard {
  let budgeted: Budget;
  try {
    budgeted = budget(h);
  } catch (err) {
    throw new Error(`computing budget view: ${(err as Error).message}`);
  }
  return { netWorth: netWorthOf(detailed(h)), budget: budgeted, accountTypeGroups: accountTypeGroups(h), balanceHistoryChart: balanceHistoryChart(h), hasSpecialDates: h.stored.specialDates.length > 0 };
}
