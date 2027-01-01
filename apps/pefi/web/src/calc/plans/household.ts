/**
 * One Book on one day, and what several of its numbers are worked out from:
 * its rows in pefigo's order, the Events placed, the Transfer Schedule. Each
 * is worked out when it is first asked for and kept on the Household, so that
 * the functions that take one share the work. Nothing is kept anywhere else:
 * a new Book or a new day needs a new Household.
 */
import type { Book } from "../../model/book.ts";
import type { Day } from "../day.ts";
import { compile, patternError } from "../pattern.ts";
import { heldUpTo, waysOf } from "../ways.ts";
import { type ForecastSettings, type Given, forecastSettings } from "./given.ts";
import { type PlacedEvent, type Placements, type Plans, atOwnDates, eventsOf, place } from "./place.ts";
import { type Schedule, type Scheduled, scheduleOf, scheduleOn } from "./schedule.ts";
import { type Stored, storedOf } from "./stored.ts";

/** How long after the latest balance a Forecast Start Day is looked for: four years have every day of the year. */
const DAYS_SEARCHED = 4 * 365 + 1;

/** pefigo's firstForecastStartDay: the first of the start days on or after a day, or that day without one. */
export function firstStartDay(from: Day, startDays: string): Day {
  const matches = compile(startDays);
  for (let day = from; day < from + DAYS_SEARCHED; day++) if (matches(day)) return day;
  return from;
}

/** The plans an entry shows what it does by, and whether they are the Baseline's. */
export interface Shown {
  readonly plans: Plans;
  readonly inBaseline: boolean;
}

export class Household {
  readonly book: Book;
  readonly given: Given;
  readonly settings: ForecastSettings;
  private storedRows: Stored | undefined;
  private allEvents: PlacedEvent[] | undefined;
  private start: { day: Day | undefined } | undefined;
  private baselinePlans: Plans | undefined;
  private ownPlans: Plans | undefined;
  private readonly unplanned = new Map<string, Plans>();
  private baselineSchedule: Schedule | undefined;
  private scheduledToday: Scheduled[] | undefined;
  private readonly kept = new Map<string, unknown>();

  constructor(book: Book, given: Given) {
    this.book = book;
    this.given = given;
    this.settings = forecastSettings(book);
  }

  get today(): Day {
    return this.given.today;
  }

  get stored(): Stored {
    return (this.storedRows ??= storedOf(this.book));
  }

  /** Every Event at its own date, by date, name and ID. */
  get events(): PlacedEvent[] {
    return (this.allEvents ??= eventsOf(this.stored));
  }

  /**
   * The Forecast Start: the first Forecast Start Day after the latest balance
   * (in pefigo also the balance's own day) of an account that isn't a Startup Share account. undefined
   * without such a balance: then there is no forecast. No Event changes it.
   * It throws when the stored Forecast Start Days aren't a date pattern.
   */
  forecastStart(): Day | undefined {
    if (this.start === undefined) {
      const error = patternError("Forecast Start Days", this.settings.startDays);
      if (error !== undefined) throw new Error(`the stored Forecast Settings: ${error}`);
      const startups = new Set(this.stored.startups.map((a) => a.id));
      let latest: Day | undefined;
      for (const b of this.stored.balances) if (!startups.has(b.accountId) && (latest === undefined || b.day > latest)) latest = b.day;
      this.start = { day: latest === undefined ? undefined : firstStartDay(waysOf(this.given).balanceBeforeTransfers ? latest : latest + 1, this.settings.startDays) };
    }
    return this.start.day;
  }

  /** The plans with the Events placed as placements say, on top of the Baseline. */
  placed(placements?: Placements): Plans {
    // pefigo reads the Forecast Start only when a share change names a Cash Account, and then fails without it.
    const h = this;
    const needsStart = this.stored.shareChanges.some((c) => c.cash !== null);
    return place(this.stored, this.events, placements, {
      get held() {
        const start = needsStart ? h.forecastStart() : undefined;
        return start === undefined ? undefined : heldUpTo(waysOf(h.given), start);
      },
    });
  }

  /** The plans as the Baseline places them: the planned Events at their own dates. */
  baseline(): Plans {
    return (this.baselinePlans ??= this.placed());
  }

  /** The plans with every Event at its own date, planned or not: every entry as its forms edit it. */
  ownDates(): Plans {
    return (this.ownPlans ??= this.placed(atOwnDates(this.events)));
  }

  /**
   * The plans an entry of an Event ("" for none) shows what it does by: the
   * Baseline's, or for an unplanned Event the Baseline with that Event alone
   * planned at its own date.
   */
  shownBy(eventId: string): Shown {
    const event = this.events.find((e) => e.id === eventId);
    if (event === undefined || event.planned) return { plans: this.baseline(), inBaseline: true };
    let plans = this.unplanned.get(eventId);
    if (plans === undefined) this.unplanned.set(eventId, (plans = this.placed({ [eventId]: event.day })));
    return { plans, inBaseline: false };
  }

  /** What make gives, worked out once for this Household under a name. */
  once<T>(name: string, make: () => T): T {
    if (!this.kept.has(name)) this.kept.set(name, make());
    return this.kept.get(name) as T;
  }

  /** The Baseline's Transfer Schedule. It throws when a Salary or a Bill of the Baseline can't be worked out. */
  schedule(): Schedule {
    return (this.baselineSchedule ??= scheduleOf(this, this.baseline()));
  }

  /** The Baseline's Transfer Schedule as of today: every template with its state and what it moves in a month. Don't change it. */
  scheduleToday(): readonly Scheduled[] {
    return (this.scheduledToday ??= scheduleOn(this.schedule(), this.today));
  }
}

/** The Household of a Book on a day. Make one when the Book or the day changes, and hand it to every function. */
export function household(book: Book, given: Given): Household {
  return new Household(book, given);
}
