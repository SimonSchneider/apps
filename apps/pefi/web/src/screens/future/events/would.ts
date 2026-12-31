// What an unplanned Event would do to the Net Worth: the forecast of the
// Overview, pefigo's Dashboard Forecast, once as it is and once with the
// Event planned on its own date, and how the two end.
import type { Day } from "../../../calc/day.ts";
import type { Asked, Points } from "../../../forecast/job.ts";

/** The same forecast with one Event counted as planned on its date. */
export function askedWith(asked: Asked, eventId: string, date: string): Asked {
  return { ...asked, params: { ...asked.params, events: { ...asked.params.events, [eventId]: date } } };
}

/** The expected Net Worth on the last day of a finished forecast. */
export function endOf(points: Points | undefined): { day: Day; worth: number } | undefined {
  if (!points || !points.done || !points.sum || points.reported === 0) return undefined;
  const last = points.reported - 1;
  const [day, worth] = [points.days[last], points.sum.mean[last]];
  return day === undefined || worth === undefined ? undefined : { day, worth };
}

export interface Difference {
  day: Day;
  without: number;
  with: number;
  /** What the Event adds to the Net Worth by then. */
  more: number;
}

/** How the two forecasts end, once both are finished and end on the same day. */
export function differenceOf(without: Points | undefined, withIt: Points | undefined): Difference | undefined {
  const [a, b] = [endOf(without), endOf(withIt)];
  if (!a || !b || a.day !== b.day) return undefined;
  return { day: a.day, without: a.worth, with: b.worth, more: b.worth - a.worth };
}
