/**
 * An account's growth models on the days they are at, each at its own Event's
 * date, as its page lists them (pefigo's internal/model/growth_model.go), and
 * what a stored rate counts as. These read a Book alone, and never throw.
 */
import type { Row } from "platform/sync/store.ts";
import { type Day, dayOf } from "../day.ts";
import { mean } from "../uncertain.ts";
import type { Book } from "../../model/book.ts";
import { valueOf } from "./recorded.ts";

/** A growth model with its dates as days: in an Event they are days after the Event's date. */
export interface PlacedGrowth {
  growth: Row<"growth">;
  start: Day;
  /** The first day it no longer applies on, or null for none. */
  end: Day | null;
}

const isDate = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text);

/** The day of an Event, or 0 for none and for one that is gone, as pefigo places their entries. */
export function eventDay(book: Book, eventId: string | null): Day {
  const event = eventId === null ? undefined : book.event.find((e) => e.id === eventId);
  return event && isDate(event.date) ? dayOf(event.date) : 0;
}

export function placedGrowth(book: Book, growth: Row<"growth">): PlacedGrowth {
  if (growth.event !== null) {
    const at = eventDay(book, growth.event);
    return { growth, start: at + (growth.startOffset ?? 0), end: growth.endOffset === null ? null : at + growth.endOffset };
  }
  // A start without a date is 1970-01-01, which is day 0.
  return { growth, start: isDate(growth.start) ? dayOf(growth.start) : 0, end: isDate(growth.end) ? dayOf(growth.end) : null };
}

/** The mean of a stored rate or volatility, as a fraction. Not a number if it can't be read. */
export function rateOf(stored: string): { mean: number; uncertain: boolean } {
  const value = valueOf(stored);
  return { mean: value ? mean(value) : NaN, uncertain: value !== undefined && value.kind !== "fixed" };
}
