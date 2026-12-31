// A Startup Share account's rounds, share changes and options in pefigo's
// order, each on the day it is at with its Event where it is now, and what a
// new one starts from.
import type { Row } from "platform/sync/store.ts";
import { type Day, dateOf, dayOf, today as todayIs } from "../../../calc/day.ts";
import type { Book } from "../../../model/book.ts";
import { amount } from "../../../ui/format.ts";
import { shownDay } from "../../../ui/fields/plain.ts";
import { shares } from "./said.ts";

type Events = Pick<Book, "event">;

/** The day of a round or a share change: in an Event, days after the Event's date. Day 0 for none. */
export function dayOfPart(book: Events, part: Pick<Row<"round">, "date" | "offset" | "event">): Day {
  const event = part.event === null ? undefined : book.event.find((e) => e.id === part.event);
  return shownDay(part, event) ?? 0;
}

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** pefigo's order of an account's rounds: latest first, and of several on one day the one that applies first, which is the one saved last. */
export function roundsOf(book: Pick<Book, "event" | "round">, accountId: string): Row<"round">[] {
  return book.round.filter((round) => round.account === accountId).sort((a, b) => dayOfPart(book, b) - dayOfPart(book, a) || (b.savedAt ?? 0) - (a.savedAt ?? 0) || byId(b, a));
}

/** An account's share changes in the order they are applied in: by day, and of several on one day the one made first, then by ID (compareChanges of calc/plans). */
export function changesOf(book: Pick<Book, "event" | "shareChange">, accountId: string): Row<"shareChange">[] {
  return book.shareChange.filter((change) => change.account === accountId).sort((a, b) => dayOfPart(book, a) - dayOfPart(book, b) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || byId(a, b));
}

const isDate = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text);

/** The day of a date of an option, which is never in an Event. undefined for none. */
export const dayOfDate = (date: string): Day | undefined => (isDate(date) ? dayOf(date) : undefined);

/** pefigo's order of an account's options: by the day they were granted, then by ID. */
export function optionsOf(book: Pick<Book, "option">, accountId: string): Row<"option">[] {
  return book.option.filter((option) => option.account === accountId).sort((a, b) => (dayOfDate(a.granted) ?? 0) - (dayOfDate(b.granted) ?? 0) || byId(a, b));
}

/** "+100 shares" and "for 5 000 kr", "−40 shares" and "for 12 000 kr": the two halves of a share change's line, each of which stays whole. */
export function changeSaid(change: Pick<Row<"shareChange">, "shares" | "price">, currency?: string): [string, string] {
  const count = change.shares ?? 0;
  return [`${count > 0 ? "+" : ""}${shares(count)}`, `for ${amount(change.price ?? 0, currency)}`];
}

/** Where a new round or share change starts: in an Event on the Event's own day, as pefigo's empty row, and else today. */
export function firstDay(book: Events, eventId: string | null, today: Day = todayIs()): { date: string; offset: number | null; event: string | null } {
  const event = book.event.find((e) => e.id === eventId);
  return event ? { date: "", offset: 0, event: event.id } : { date: dateOf(today), offset: null, event: null };
}
