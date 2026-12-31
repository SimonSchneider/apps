/**
 * A day as the calculations count it: the number of days since 1970-01-01, as
 * pefigo stores dates. Stored dates are YYYY-MM-DD, and become days here.
 */
export type Day = number;

export interface Parts {
  year: number;
  /** 1 to 12 */
  month: number;
  day: number;
}

/** The day of a year, month and day, where the month and the day may be outside their range: month 13 is January of the next year. */
export function fromParts(year: number, month: number, day: number): Day {
  // A civil date to days, after Howard Hinnant.
  const y0 = year + Math.floor((month - 1) / 12);
  const m = (((month - 1) % 12) + 12) % 12 + 1;
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5);
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468 + day - 1;
}

export function parts(day: Day): Parts {
  // Days to a civil date, after Howard Hinnant.
  const z = day + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day: doy - Math.floor((153 * mp + 2) / 5) + 1 };
}

/** The day of a stored date. It must be a real YYYY-MM-DD. */
export function dayOf(date: string): Day {
  return fromParts(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)));
}

/** The day of a text that may be anything, as pefigo reads a date: exactly YYYY-MM-DD, of a day there is. Throws otherwise. */
export function parseDate(text: string): Day {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) throw new Error(`"${text}" is not a date, such as 2026-03-25`);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12) throw new Error(`"${text}" has no such month`);
  if (day < 1 || day > fromParts(year, month + 1, 1) - fromParts(year, month, 1)) throw new Error(`"${text}" has no such day`);
  return fromParts(year, month, day);
}

/** A day as a stored date. */
export function dateOf(day: Day): string {
  const p = parts(day);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** 0 is Sunday. */
export function weekday(day: Day): number {
  return (((day + 4) % 7) + 7) % 7;
}

/** The user's own today, not the day in UTC. */
export function today(now: Date = new Date()): Day {
  return fromParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
