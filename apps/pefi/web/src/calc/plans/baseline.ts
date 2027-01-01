/**
 * The Baseline: which Events are placed and which are left out, and the
 * Forecast Start.
 */
import { type Day, dateOf } from "../day.ts";
import { type Household, firstStartDay } from "./household.ts";
import { compareText } from "./text.ts";

export interface EventShown {
  id: string;
  name: string;
  date: string;
}

export interface Baseline {
  /** The planned Events, which the Baseline places at their own dates, by date, name and ID. */
  events: EventShown[];
  /** The unplanned Events, which it leaves out. */
  leftOutEvents: EventShown[];
  /** The IDs of the accounts it leaves out with them, in order. */
  leftOutAccounts: string[];
}

export function baseline(h: Household): Baseline {
  const plans = h.baseline();
  const placed = new Set(plans.events.map((e) => e.id));
  const shown = (e: { id: string; name: string; day: number }): EventShown => ({ id: e.id, name: e.name, date: dateOf(e.day) });
  return { events: plans.events.map(shown), leftOutEvents: h.events.filter((e) => !placed.has(e.id)).map(shown), leftOutAccounts: [...plans.leftOutAccounts].sort(compareText) };
}

/**
 * The Forecast Start: the first Forecast Start Day after the latest
 * recorded balance of an account that isn't a Startup Share account. null
 * without one: then there is no forecast. It throws when the stored Forecast
 * Start Days aren't a date pattern.
 */
export function forecastStart(h: Household): string | null {
  const start = h.forecastStart();
  return start === undefined ? null : dateOf(start);
}

/**
 * Where a forecast starts with the balances that Payday records on a day, if
 * the Forecast Start Days have the day itself and then skip some. undefined
 * when nothing is skipped.
 */
export function startSkipped(h: Household, day: Day): string | undefined {
  const { startDays } = h.settings;
  if (firstStartDay(day, startDays) !== day) return undefined;
  const start = firstStartDay(day + 1, startDays);
  return start === day + 1 ? undefined : dateOf(start);
}
