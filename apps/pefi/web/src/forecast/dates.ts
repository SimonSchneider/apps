// Which Special Dates and Events a chart of a forecast marks. Nothing here
// draws, so it can be tested.
import { type Day, dateOf, dayOf } from "../calc/day.ts";
import type { Markline } from "../calc/plans/index.ts";
import type { Book } from "../model/book.ts";
import type { Marker } from "../ui/charts/time.ts";
import { isToday, lineColor } from "./chart.ts";

/** A Special Date or an Event on the chart's time. */
export interface Dated {
  day: Day;
  date: string;
  name: string;
  /** "" for none. */
  color: string;
  event: boolean;
  /** Whether it is the last Special Date of all, which is where the forecast on the overview ends. */
  ends: boolean;
}

/** The Special Dates and Events that are in the time the chart shows, by date. The chart marks them all. */
export function datesShown(book: Book, lines: readonly Markline[], today: Day, from: Day, to: Day): Dated[] {
  const todayDate = dateOf(today);
  const every: Dated[] = lines
    .filter((line) => !isToday(line, todayDate))
    .map((line) => ({ day: dayOf(line.date), date: line.date, name: line.name, color: lineColor(book, line), event: line.bottom, ends: false }))
    .sort((a, b) => a.day - b.day);
  const last = every.findLast((d) => !d.event);
  if (last) last.ends = true;
  return every.filter((d) => d.day >= from && d.day <= to);
}

/**
 * The dates as the chart marks them. Where they are too close together for
 * every name, it names them in the order given: those in `first`, which are
 * the dates that the screen is about, then where the forecast ends, then the
 * nearest ahead, and then the latest before today.
 */
export function markersDrawn(dates: readonly Dated[], today: Day, first: readonly { date: string; name: string }[] = []): Marker[] {
  const asked = dates.filter((d) => first.some((f) => f.date === d.date && f.name === d.name));
  const order = new Set([...asked, ...dates.filter((d) => d.ends), ...dates.filter((d) => d.day >= today), ...dates.filter((d) => d.day < today).reverse()]);
  return [...order].map((d) => ({ day: d.day, name: d.name, color: d.color || null, row: d.event ? "bottom" : "top" }));
}
