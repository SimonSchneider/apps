// What pefigo checks before it saves an Event (internal/model/event.go): it
// needs a name and a date. Each gives the reason to show next to the field, or
// nothing when the value can be saved.
import { dayOf } from "../../../calc/day.ts";

/** pefigo's checkRequired for a name. Spaces alone are a name to pefigo, but not here. */
export function nameError(name: string): string | undefined {
  return name.trim() === "" ? "It needs a name." : undefined;
}

/** pefigo's checkRequired for a date: day 0, 1970-01-01, is how "no date" is stored. */
export function dateError(date: string): string | undefined {
  return !/^\d{4}-\d{2}-\d{2}$/.test(date) || dayOf(date) === 0 ? "An Event needs a date." : undefined;
}
