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
  /** Whether the chart draws its line. */
  drawn: boolean;
}

/**
 * How many dates the chart draws at most. A household can have nineteen
 * Special Dates and seven Events, and on a phone that many lines hide the
 * chart, with room to name a handful of them. The others are in the list
 * under it.
 */
export interface Room {
  special: number;
  events: number;
}

export const PHONE: Room = { special: 4, events: 3 };
export const WIDE: Room = { special: 10, events: 6 };

/**
 * The Special Dates and Events that are in the time the chart shows, by
 * date, and which of them it draws: the last Special Date, which is where
 * the forecast ends, then the next ones from today on, and the latest ones
 * before today if there is still room. The same for Events. One that is
 * close to a date already drawn is left to the list, so that the lines
 * spread over the chart and their names have room: over ten years a phone
 * marks about every other year, and over thirty about every fourth. Those
 * in `first` come before all others: the dates that the screen is about.
 */
export function datesShown(book: Book, lines: readonly Markline[], today: Day, from: Day, to: Day, room: Room, first: readonly { date: string; name: string }[] = []): Dated[] {
  const todayDate = dateOf(today);
  const every: Dated[] = lines
    .filter((line) => !isToday(line, todayDate))
    .map((line) => ({ day: dayOf(line.date), date: line.date, name: line.name, color: lineColor(book, line), event: line.bottom, drawn: false }))
    .sort((a, b) => a.day - b.day);
  const all = every.filter((d) => d.day >= from && d.day <= to);
  for (const event of [false, true]) {
    const kind = all.filter((d) => d.event === event);
    const most = event ? room.events : room.special;
    const apart = (to - from) / (most * 2);
    // Where the forecast ends is the last Special Date of all, when it is in view.
    const last = event ? [] : every.filter((d) => !d.event).slice(-1).filter((d) => kind.includes(d));
    const asked = kind.filter((d) => first.some((f) => f.date === d.date && f.name === d.name));
    const order = new Set([...asked, ...last, ...kind.filter((d) => d.day >= today), ...kind.filter((d) => d.day < today).reverse()]);
    const drawn: Dated[] = [];
    for (const dated of order) {
      if (drawn.length >= most) break;
      if (drawn.every((d) => Math.abs(d.day - dated.day) >= apart)) drawn.push(dated);
    }
    for (const dated of drawn) dated.drawn = true;
  }
  return all;
}

/**
 * The dates as the chart marks them. It names them in the order given while
 * there is room: the nearest ahead first.
 */
export function markersDrawn(dates: readonly Dated[], today: Day): Marker[] {
  const drawn = dates.filter((d) => d.drawn);
  const order = [...drawn.filter((d) => d.day >= today), ...drawn.filter((d) => d.day < today).reverse()];
  return order.map((d) => ({ day: d.day, name: d.name, color: d.color || null, row: d.event ? "bottom" : "top" }));
}
