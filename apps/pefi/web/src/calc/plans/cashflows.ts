/**
 * Cashflows: a month of the recurring transfers as a flow between the
 * accounts, or between their Account Types, with Income and Expenses at the
 * ends (pefigo's GetTransferChartData).
 */
import { waysOf } from "../ways.ts";
import { NO_COLOR } from "./budget.ts";
import { UNCATEGORIZED } from "./dashboard.ts";
import type { Household } from "./household.ts";
import { monthly } from "./schedule.ts";
import { compareText } from "./text.ts";

export const INCOME = "Income";
export const EXPENSES = "Expenses";

export interface FlowNode {
  /** What links name it by: an account's or an Account Type's name, or Income or Expenses. Two of one name are one in the chart. */
  name: string;
  label: string;
  /** "" for none. */
  color: string;
}

export interface FlowLink {
  source: string;
  target: string;
  value: number;
  /** The names of the Transfer Templates in it. */
  label: string;
}

/** Everything that leaves each node in a month, by the node's name. */
export function leaving(links: readonly FlowLink[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const link of links) totals.set(link.source, (totals.get(link.source) ?? 0) + link.value);
  return totals;
}

export interface Cashflows {
  /** Only those a link uses: the accounts by name and ID, or the Account Types by name and color, then Income and Expenses. */
  nodes: FlowNode[];
  /** By source and target. */
  links: FlowLink[];
  /** The Transfer Templates that would be in it, and are left out: those that say so themselves, in the schedule's order. */
  leftOut: { id: string; name: string }[];
}

/** pefigo's SimplifyChartLinks: opposite links set off against each other, by source and target. */
function simplify(links: readonly FlowLink[]): FlowLink[] {
  const net = new Map<string, FlowLink>();
  const key = (source: string, target: string) => JSON.stringify([source, target]);
  for (const link of links) {
    if (link.source === link.target) continue;
    const reverseKey = key(link.target, link.source);
    const reverse = net.get(reverseKey);
    if (reverse !== undefined) {
      const value = reverse.value - link.value;
      if (value > 0) reverse.value = value;
      else {
        net.delete(reverseKey);
        if (value < 0) net.set(key(link.source, link.target), { ...link, value: -value });
      }
      continue;
    }
    const same = net.get(key(link.source, link.target));
    if (same === undefined) net.set(key(link.source, link.target), { ...link });
    else net.set(key(link.source, link.target), { ...same, value: same.value + link.value, label: `${same.label}, ${link.label}` });
  }
  return [...net.values()].filter((l) => l.value > 0).sort((a, b) => compareText(a.source, b.source) || compareText(a.target, b.target));
}

/** The cashflows as of today. It throws when the Baseline's Transfer Schedule can't be worked out. */
export function cashflows(h: Household, groupBy: "account" | "accountType"): Cashflows {
  let on;
  try {
    on = h.scheduleToday();
  } catch (err) {
    throw new Error(`loading transfer schedule: ${(err as Error).message}`);
  }
  const accounts = h.stored.accounts;
  const types = new Map(h.stored.accountTypes.map((t) => [t.id, { name: t.name, color: t.color }]));
  const uncategorized = { name: UNCATEGORIZED, color: NO_COLOR };
  const typeOf = (typeId: string | null) => types.get(typeId ?? "") ?? uncategorized;
  let nodes: FlowNode[];
  const nodeOf = new Map<string, string>();
  if (groupBy === "accountType") {
    const used = new Map<string, { name: string; color: string }>();
    for (const account of accounts) {
      used.set(types.has(account.accountType ?? "") ? account.accountType! : "", typeOf(account.accountType));
      nodeOf.set(account.id, typeOf(account.accountType).name);
    }
    // pefigo lists them in any order. Here they are by name and color.
    nodes = [...used.values()].map((t) => ({ name: t.name, label: t.name, color: t.color })).sort((a, b) => compareText(a.name, b.name) || compareText(a.color, b.color));
  } else {
    nodes = accounts.map((a) => ({ name: a.name, label: a.name, color: typeOf(a.accountType).color }));
    for (const account of accounts) nodeOf.set(account.id, account.name);
  }
  nodes.push({ name: INCOME, label: INCOME, color: "#388E3C" }, { name: EXPENSES, label: EXPENSES, color: "#D32F2F" });

  // pefigo leaves out what has Matkort in its name, whatever else is in it, a Salary and a Bill too. Here a stored Transfer Template says so itself.
  const byName = waysOf(h.given).cashflowsSkipMatkort;
  const saysSo = new Set(byName ? [] : h.book.transfer.filter((t) => t.noCashflow).map((t) => t.id));
  const leftOut: Cashflows["leftOut"] = [];
  const total = new Map<string, FlowLink>();
  for (const t of monthly(on)) {
    const tt = t.template;
    if (byName && tt.name.includes("Matkort")) continue;
    if (!(t.amount > 0)) continue;
    const source = tt.from === "" ? INCOME : (nodeOf.get(tt.from) ?? "");
    const target = tt.to === "" ? EXPENSES : (nodeOf.get(tt.to) ?? "");
    if (source === "" || target === "" || source === target) continue;
    if (tt.source === undefined && saysSo.has(tt.id)) {
      leftOut.push({ id: tt.id, name: tt.name });
      continue;
    }
    const key = JSON.stringify([source, target]);
    const link = total.get(key);
    if (link === undefined) total.set(key, { source, target, value: t.amount, label: tt.name });
    else total.set(key, { source, target, value: link.value + t.amount, label: `${link.label}, ${tt.name}` });
  }
  const links = simplify([...total.values()].filter((l) => l.value > 0));
  return { nodes: nodes.filter((n) => links.some((l) => l.source === n.name || l.target === n.name)), links, leftOut };
}
