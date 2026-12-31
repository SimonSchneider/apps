/**
 * How often something with a recurrence is charged, counted by the days that
 * its date pattern matches: nothing here reads a pattern itself, so `*-*-31`
 * has the months it has, and `*-*-last` every month.
 */
import { type Day, fromParts, parts } from "../day.ts";
import { compile, validPattern } from "../pattern.ts";

/**
 * How many days a recurrence matches in each of so many months, from the
 * month of a day on. undefined for a recurrence that isn't a date pattern,
 * which is never charged.
 */
export function chargesByMonth(recurrence: string, today: Day, months: number): number[] | undefined {
  if (!validPattern(recurrence)) return undefined;
  const { year, month } = parts(today);
  const matches = compile(recurrence);
  const counts: number[] = [];
  for (let m = 0; m < months; m++) {
    let times = 0;
    for (let day = fromParts(year, month + m, 1), end = fromParts(year, month + m + 1, 1); day < end; day++) if (matches(day)) times++;
    counts.push(times);
  }
  return counts;
}

/**
 * How many days a recurrence matches in the twelve months that start with the
 * first day of a day's month: 12 for the 25th of every month, 4 for the first
 * of every third month, 1 for a day of the year, and 7 for the 31st of every
 * month. undefined for a recurrence that isn't a date pattern.
 */
export function chargesInYear(recurrence: string, today: Day): number | undefined {
  return chargesByMonth(recurrence, today, 12)?.reduce((sum, times) => sum + times, 0);
}
