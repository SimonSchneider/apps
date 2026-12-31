// Where the accounts and the flows between them go in the cashflow diagram:
// columns from left to right, from where money comes from to where it ends up,
// with each flow as wide as its amount. Nothing here draws.
import type { Paint } from "./colors.ts";

/** An account or an account type, or the world outside: Income and Expenses. */
export interface FlowNode {
  id: string;
  name: string;
  /** As #rrggbb: its account type's color in pefigo. */
  color?: string | null;
  /**
   * The paint it has everywhere else, in place of `color`: `paintOf` of
   * ui/fields for an Account Type, so that its bar and its flows have the
   * color of its dot in a list also when none was chosen for it.
   */
  paint?: Paint | undefined;
}

/** What goes from one node to another in a month. */
export interface Flow {
  from: string;
  to: string;
  amount: number;
  /** What it consists of: the names of its transfers. */
  label?: string;
}

export interface PlacedNode {
  id: string;
  name: string;
  color?: string | null;
  paint?: Paint | undefined;
  /** Its column, from 0 on the left. */
  layer: number;
  /** The room it has, which fits its name. */
  top: number;
  height: number;
  /** Its bar, as high as its amount. */
  barTop: number;
  barHeight: number;
  /** What comes in and what goes out. The larger of them is its amount. */
  in: number;
  out: number;
}

export interface PlacedFlow {
  /** Its place among the flows that were given. */
  index: number;
  from: string;
  to: string;
  amount: number;
  label?: string;
  /** As wide as its amount. A hair for the smallest, which is drawn a little wider. */
  width: number;
  /** The middle of its ends, at its source and at its target. */
  y0: number;
  y1: number;
}

export interface Arranged {
  height: number;
  layers: number;
  nodes: PlacedNode[];
  flows: PlacedFlow[];
}

export interface ArrangeOptions {
  /** The height to fill. Without one, by the number of nodes, and of those in the fullest column. */
  height?: number;
  /** The least room of a node, for the two lines of its name and amount. */
  slot?: number;
  gap?: number;
}

/**
 * Columns and heights, which don't depend on the width, so the diagram's
 * height is known before it is on screen.
 *
 * A node is one column to the right of the last node that pays into it, and
 * those that pay nobody are in the last column. Within a column, nodes are put
 * near the ones they're connected to, so that fewer flows cross. Flows that
 * aren't above zero, to itself, or to a node that isn't given are left out, and
 * so are nodes without a flow, as in pefigo.
 */
export function arrangeFlows(nodes: readonly FlowNode[], flows: readonly Flow[], options: ArrangeOptions = {}): Arranged {
  const { slot = 30, gap = 6 } = options;
  const known = new Set(nodes.map((n) => n.id));
  const used = flows.map((f, index) => ({ ...f, index })).filter((f) => f.amount > 0 && f.from !== f.to && known.has(f.from) && known.has(f.to));
  const ids = nodes.map((n) => n.id).filter((id) => used.some((f) => f.from === id || f.to === id));
  if (!ids.length) return { height: 0, layers: 0, nodes: [], flows: [] };
  const outs = new Map(ids.map((id) => [id, used.filter((f) => f.from === id)]));
  const ins = new Map(ids.map((id) => [id, used.filter((f) => f.to === id)]));

  // Money that goes round in a circle has a flow that points back. Those don't count for the columns.
  const back = new Set<number>();
  const state = new Map<string, "open" | "done">();
  const visit = (id: string): void => {
    state.set(id, "open");
    for (const f of outs.get(id)!) {
      if (state.get(f.to) === "open") back.add(f.index);
      else if (!state.has(f.to)) visit(f.to);
    }
    state.set(id, "done");
  };
  for (const id of [...ids.filter((id) => !ins.get(id)!.length), ...ids]) if (!state.has(id)) visit(id);

  const layer = new Map(ids.map((id) => [id, 0]));
  const forward = used.filter((f) => !back.has(f.index));
  // The longest way to each node: every round settles one more column.
  for (let round = 0, moved = true; moved && round < ids.length; round++) {
    moved = false;
    for (const f of forward) {
      if (layer.get(f.to)! < layer.get(f.from)! + 1) {
        layer.set(f.to, layer.get(f.from)! + 1);
        moved = true;
      }
    }
  }
  const last = Math.max(1, ...layer.values());
  for (const id of ids) if (!forward.some((f) => f.from === id)) layer.set(id, last);

  const columns: string[][] = Array.from({ length: last + 1 }, () => []);
  for (const id of ids) columns[layer.get(id)!]!.push(id);
  untangle(columns, used);

  const value = (id: string, list: Map<string, { amount: number }[]>) => list.get(id)!.reduce((sum, f) => sum + f.amount, 0);
  const amountOf = new Map(ids.map((id) => [id, Math.max(value(id, ins), value(id, outs))]));
  const busiest = Math.max(...columns.map((c) => c.length));
  const target = options.height ?? Math.min(1400, Math.max(340, busiest * (slot + gap) * 1.35, ids.length * 18));
  const total = (column: string[], k: number) => column.reduce((sum, id) => sum + Math.max(amountOf.get(id)! * k, slot), 0) + gap * (column.length - 1);
  // The largest scale at which the fullest column still fits.
  let [lo, hi] = [0, target / Math.max(...columns.map((c) => c.reduce((sum, id) => sum + amountOf.get(id)!, 0)))];
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    if (columns.every((c) => total(c, k) <= target)) lo = k;
    else hi = k;
  }
  const k = lo;
  const height = Math.ceil(Math.max(...columns.map((c) => total(c, k))));

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const placed = new Map<string, PlacedNode>();
  columns.forEach((column, l) => {
    let top = (height - total(column, k)) / 2;
    for (const id of column) {
      const [h, bar] = [Math.max(amountOf.get(id)! * k, slot), Math.max(amountOf.get(id)! * k, 2)];
      const n = byId.get(id)!;
      placed.set(id, { id, name: n.name, color: n.color, ...(n.paint !== undefined && { paint: n.paint }), layer: l, top, height: h, barTop: top + (h - bar) / 2, barHeight: bar, in: value(id, ins), out: value(id, outs) });
      top += h + gap;
    }
  });

  // Along a node's side its flows are in the order of where they lead, so they don't cross each other there.
  const middle = (id: string) => placed.get(id)!.barTop + placed.get(id)!.barHeight / 2;
  const ends = new Map<number, { y0: number; y1: number }>(used.map((f) => [f.index, { y0: 0, y1: 0 }]));
  for (const id of ids) {
    const node = placed.get(id)!;
    let at = node.barTop;
    for (const f of [...outs.get(id)!].sort((a, b) => middle(a.to) - middle(b.to))) {
      ends.get(f.index)!.y0 = at + (f.amount * k) / 2;
      at += f.amount * k;
    }
    at = node.barTop;
    for (const f of [...ins.get(id)!].sort((a, b) => middle(a.from) - middle(b.from))) {
      ends.get(f.index)!.y1 = at + (f.amount * k) / 2;
      at += f.amount * k;
    }
  }
  return {
    height,
    layers: last + 1,
    nodes: columns.flat().map((id) => placed.get(id)!),
    flows: used.map((f) => ({ index: f.index, from: f.from, to: f.to, amount: f.amount, ...(f.label !== undefined && { label: f.label }), width: f.amount * k, ...ends.get(f.index)! })),
  };
}

/** Sorts each column by where its nodes' neighbours are, a few times forth and back. */
function untangle(columns: string[][], flows: readonly { from: string; to: string; amount: number }[]): void {
  const place = new Map<string, number>();
  const update = () => columns.forEach((c) => c.forEach((id, i) => place.set(id, c.length > 1 ? i / (c.length - 1) : 0.5)));
  const sort = (column: string[], toward: "from" | "to") => {
    const self = toward === "from" ? "to" : "from";
    const wish = new Map(
      column.map((id) => {
        const near = flows.filter((f) => f[self] === id);
        const weight = near.reduce((sum, f) => sum + f.amount, 0);
        return [id, weight ? near.reduce((sum, f) => sum + place.get(f[toward])! * f.amount, 0) / weight : place.get(id)!];
      }),
    );
    column.sort((a, b) => wish.get(a)! - wish.get(b)!);
    update();
  };
  update();
  for (let round = 0; round < 3; round++) {
    for (let l = 1; l < columns.length; l++) sort(columns[l]!, "from");
    for (let l = columns.length - 2; l >= 0; l--) sort(columns[l]!, "to");
  }
}

/** Where an arrow key leads from a node: along its column, or to the node of the next column that is nearest in height. */
export function neighbour(nodes: readonly PlacedNode[], from: PlacedNode, key: string): PlacedNode | undefined {
  const middle = (n: PlacedNode) => n.top + n.height / 2;
  if (key === "ArrowUp" || key === "ArrowDown") {
    const column = nodes.filter((n) => n.layer === from.layer).sort((a, b) => a.top - b.top);
    return column[column.indexOf(from) + (key === "ArrowDown" ? 1 : -1)];
  }
  if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
  const next = nodes.filter((n) => n.layer === from.layer + (key === "ArrowRight" ? 1 : -1));
  return next.sort((a, b) => Math.abs(middle(a) - middle(from)) - Math.abs(middle(b) - middle(from)))[0];
}

export const BAR = 8;
/** The least from one column to the next at which the diagram is fitted into its width, with names cut short. */
const TIGHT = 72;
/** From one column to the next when it isn't: room for most of a name. */
const ROOMY = 124;

export interface Across {
  /** How wide the diagram is: the width it was given, or more if its columns need it, and then it scrolls sideways. */
  width: number;
  /** The left edge of a column's bars. */
  x: (layer: number) => number;
  /** The room for a name next to a bar of a column. */
  room: (layer: number) => number;
}

/**
 * Where the columns are. The names are to the right of their bars, so the last
 * column leaves room for its own. Up to four columns fit a phone. More of them
 * keep a distance at which names can be read, and the diagram gets wider than
 * its box.
 */
export function across(layers: number, width: number): Across {
  const names = Math.min(160, Math.max(84, width * 0.3));
  const fitted = layers > 1 ? (width - names - BAR) / (layers - 1) : 0;
  const step = fitted >= TIGHT || layers < 2 ? Math.max(0, fitted) : ROOMY;
  return {
    width: Math.max(width, Math.ceil((layers - 1) * step + BAR + names)),
    x: (layer) => layer * step,
    room: (layer) => Math.max(0, (layer === layers - 1 ? names : step - BAR) - 10),
  };
}

const px = (n: number): number => Math.round(n * 10) / 10;

/**
 * The shape of a flow: a band of one width from the right of its source to the
 * left of its target, which leaves and arrives level. One that points back
 * takes a wider turn.
 */
export function flowPath(x0: number, y0: number, x1: number, y1: number, width: number): string {
  const bend = x1 > x0 ? (x1 - x0) / 2 : 40;
  const h = width / 2;
  const edge = (xa: number, ya: number, xb: number, yb: number, dir: number) => `C${px(xa + bend * dir)} ${px(ya)} ${px(xb - bend * dir)} ${px(yb)} ${px(xb)} ${px(yb)}`;
  return `M${px(x0)} ${px(y0 - h)}${edge(x0, y0 - h, x1, y1 - h, 1)}L${px(x1)} ${px(y1 + h)}${edge(x1, y1 + h, x0, y0 + h, -1)}Z`;
}
