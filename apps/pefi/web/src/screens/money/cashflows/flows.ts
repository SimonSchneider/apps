// The Cashflows for the diagram and the list: pefigo's nodes and links
// (`cashflows` of calc/plans), each node in the color its Account Type has on
// every other screen.
import type { Household } from "../../../calc/plans/index.ts";
import { cashflows, leaving } from "../../../calc/plans/index.ts";
import type { Flow, FlowNode } from "../../../ui/charts/Cashflow.tsx";
import { type Paint, paint } from "../../../ui/charts/colors.ts";
import { paintOf } from "../../../ui/fields/plain.ts";
import { UNCATEGORIZED_COLOR } from "../../balances/order.ts";

export type GroupBy = "account" | "accountType";

/** The two that aren't accounts, as pefigo names them. */
const OUTSIDE = new Set(["Income", "Expenses"]);

export interface FlowsFrom {
  /** The node's name. */
  from: string;
  paint: Paint | undefined;
  /** Everything that leaves it in a month. */
  total: number;
  /** By amount, the largest first. */
  to: { name: string; amount: number; transfers: string }[];
}

export interface Flows {
  nodes: FlowNode[];
  flows: Flow[];
  /** The same as a list: every node that money leaves, with where it goes. Income first, then the largest. */
  list: FlowsFrom[];
  /** The transfers that would be in it, and say themselves that they are left out. */
  leftOut: { id: string; name: string }[];
}

/** The cashflows of a month as of today. It throws when `cashflows` does. */
export function flowsOf(h: Household, by: GroupBy): Flows {
  const { nodes, links, leftOut } = cashflows(h, by);
  const { book } = h;
  const grey = paint(0, UNCATEGORIZED_COLOR);
  const typeOf = (id: string | null) => book.accountType.find((t) => t.id === id);
  const paintOfNode = (name: string, color: string): Paint => {
    // Income and Expenses keep pefigo's green and red.
    if (OUTSIDE.has(name)) return paint(0, color);
    // pefigo names a node by its name alone: two accounts, or two types, of one name are one node, in the color of the first.
    const type = by === "accountType" ? book.accountType.find((t) => t.name === name && t.color === color) : typeOf(book.account.find((a) => a.name === name)?.accountType ?? null);
    return type ? paintOf(book.accountType, type) : grey;
  };
  const painted = nodes.map((n): FlowNode => ({ id: n.name, name: n.label || "No name", color: n.color, paint: paintOfNode(n.name, n.color) }));
  const paints = new Map(painted.map((n) => [n.id, n.paint]));
  const labels = new Map(painted.map((n) => [n.id, n.name]));
  const from = new Map<string, FlowsFrom>();
  const totals = leaving(links);
  for (const link of links) {
    let group = from.get(link.source);
    if (!group) from.set(link.source, (group = { from: labels.get(link.source) ?? link.source, paint: paints.get(link.source), total: totals.get(link.source)!, to: [] }));
    group.to.push({ name: labels.get(link.target) ?? link.target, amount: link.value, transfers: link.label });
  }
  const list = [...from.entries()]
    .sort(([a, x], [b, y]) => Number(b === "Income") - Number(a === "Income") || y.total - x.total || (a < b ? -1 : 1))
    .map(([, group]) => ({ ...group, to: group.to.sort((x, y) => y.amount - x.amount) }));
  return { nodes: painted, flows: links.map((l) => ({ from: l.source, to: l.target, amount: l.value, label: l.label })), list, leftOut };
}
