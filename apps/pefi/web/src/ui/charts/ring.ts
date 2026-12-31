// The parts of a whole around a ring: how far around each goes, and its shape.
import { type Paint, paint } from "./colors.ts";

/** A part of a whole: an account type among the assets, a category of the budget. */
export interface RingPart {
  id: string;
  name: string;
  value: number;
  /** The color chosen for it, as #rrggbb. Without one it has the charts' color of its place among the parts. */
  color?: string | null;
  /**
   * The paint it has everywhere else, in place of `color`: `paintOf` of
   * ui/fields for an Account Type or a category, so that its arc has the color
   * of its dot in a list also when none was chosen for it.
   */
  paint?: Paint;
  /** What it consists of, which is listed when it's picked: the accounts of a type, the entries of a category. */
  items?: readonly { name: string; value: number }[];
}

export interface Arc {
  /** The part's id, or "other" for the small parts together. */
  id: string;
  /** The parts in it: several in "other". */
  parts: string[];
  value: number;
  /** Of the whole, 0 to 1. */
  share: number;
  /** Where it starts and ends, in turns from the top, clockwise. */
  start: number;
  end: number;
  paint: Paint | undefined;
}

export const OTHER = "other";

/** The paint of a part: its own, or the one of its color and its place among the parts. */
export function partPaint(part: RingPart, index: number): Paint {
  return part.paint ?? paint(index, part.color);
}

/**
 * The arcs of the parts that are above zero, in their order. Parts below
 * `small` of the whole would be slivers that nobody can tap or tell apart, so
 * two or more of them are drawn as one arc at the end. The list next to the
 * ring still has each of them.
 */
export function ringArcs(parts: readonly RingPart[], small = 0.02): { total: number; arcs: Arc[] } {
  const positive = parts.map((part, index) => ({ part, index })).filter(({ part }) => part.value > 0);
  const total = positive.reduce((sum, { part }) => sum + part.value, 0);
  if (!(total > 0)) return { total: 0, arcs: [] };
  const tiny = positive.filter(({ part }) => part.value / total < small);
  const folded = new Set(tiny.length > 1 ? tiny.map(({ part }) => part.id) : []);
  const arcs: Arc[] = [];
  let at = 0;
  const add = (id: string, ids: string[], value: number, p: Paint | undefined) => {
    arcs.push({ id, parts: ids, value, share: value / total, start: at, end: at + value / total, paint: p });
    at += value / total;
  };
  for (const { part, index } of positive) if (!folded.has(part.id)) add(part.id, [part.id], part.value, partPaint(part, index));
  if (folded.size) add(OTHER, [...folded], tiny.reduce((sum, { part }) => sum + part.value, 0), undefined);
  return { total, arcs };
}

const px = (n: number): number => Math.round(n * 100) / 100;

/**
 * An arc of a ring around (cx, cy), between two radii, from one place to
 * another in turns. `gap` pixels are left free between it and its neighbour,
 * the same at the inner and the outer edge.
 */
export function arcPath(cx: number, cy: number, inner: number, outer: number, start: number, end: number, gap = 0): string {
  const point = (r: number, turn: number) => {
    const a = turn * 2 * Math.PI;
    return `${px(cx + r * Math.sin(a))} ${px(cy - r * Math.cos(a))}`;
  };
  if (end - start >= 0.9999) {
    // A whole ring is two halves, as an arc can't end where it starts.
    const half = (r: number, sweep: number) => `M${point(r, 0)}A${r} ${r} 0 1 ${sweep} ${point(r, 0.5)}A${r} ${r} 0 1 ${sweep} ${point(r, 0)}Z`;
    return half(outer, 1) + half(inner, 0);
  }
  const middle = (start + end) / 2;
  const edge = (r: number): [number, number] => {
    const inset = gap / 2 / r / (2 * Math.PI);
    return [Math.min(middle, start + inset), Math.max(middle, end - inset)];
  };
  const [o0, o1] = edge(outer);
  const [i0, i1] = edge(inner);
  const large = (a: number, b: number) => (b - a > 0.5 ? 1 : 0);
  return `M${point(outer, o0)}A${outer} ${outer} 0 ${large(o0, o1)} 1 ${point(outer, o1)}L${point(inner, i1)}A${inner} ${inner} 0 ${large(i0, i1)} 0 ${point(inner, i0)}Z`;
}
