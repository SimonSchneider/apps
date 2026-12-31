// How an account went: its balances up to today as the points of a chart.
import type { Day } from "../../calc/day.ts";
import type { Point } from "../../ui/charts/points.ts";
import { type Recorded, asOf } from "../balances/recorded.ts";

/** Every readable balance up to today, oldest first. Later ones are plans, not history, as in pefigo's Balance History. */
export function historyOf(list: readonly Recorded[], today: Day): Point[] {
  return list.filter((r) => r.day <= today && !Number.isNaN(r.mean)).map((r) => ({ day: r.day, value: r.mean }));
}

/**
 * The last year for a spark line: what it held when the year began, each
 * balance since, and today, where it still holds its last one. Empty without
 * a balance up to today.
 */
export function sparkOf(list: readonly Recorded[], today: Day, days = 365): Point[] {
  const history = historyOf(list, today);
  const last = history.at(-1);
  if (!last) return [];
  const from = today - days;
  const points = history.filter((p) => p.day > from);
  const before = asOf(list, from);
  if (before && !Number.isNaN(before.mean)) points.unshift({ day: from, value: before.mean });
  if (last.day < today) points.push({ day: today, value: last.value });
  return points;
}
