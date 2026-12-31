// What the Event's page changes in more than one place at once: taking an
// entry out of the Event, deleting the Event with what is in it or without,
// and moving it. Each is a Step of ui/edit.ts, made and undone as one.
import type { Row } from "platform/sync/store.ts";
import type { Book, Kind } from "../../../model/book.ts";
import { type Step, dissolving, moving, removing } from "../../../ui/edit.ts";

type AnyRow = Row<Kind>;

/**
 * An investment round that joins or leaves an Event counts as saved then, as
 * in pefigo, where moving it saves it again: of several rounds on one day the
 * one saved last applies.
 */
function stamped(step: Step, now: number): Step {
  return { ...step, changed: step.changed.map((c) => (c.row.type === "round" && Object.keys(c.fields).length > 0 ? { row: c.row, fields: { ...c.fields, savedAt: now } } : c)) };
}

/**
 * Why the Event's page doesn't take an entry out to another Event or to the
 * Baseline, or nothing when it does. An End leaves its Event from its own
 * page only, as in pefigo (ADR 0009, 0010). A share change may come to a day
 * that the account has one on already.
 */
export function refusal(row: AnyRow): string | undefined {
  if (row.type === "transferEnd" || row.type === "salaryEnd" || row.type === "billEnd") return "An End is changed on the page of what it ends.";
  return undefined;
}

/**
 * Taking an entry out of its Event: to the Baseline (undefined) or to another
 * Event. It keeps the days it applies on, and a transfer, a Salary and a Bill
 * bring along their parts that were where they were.
 */
export function takingOut(book: Book, row: AnyRow, to: Row<"event"> | undefined, now: number): Step {
  return stamped(moving(book, row, to), now);
}

/** Deleting an Event and keeping what is in it: every entry joins the Baseline on the days it applies on now. */
export function keeping(book: Book, event: Row<"event">, now: number): Step {
  return stamped(dissolving(book, event), now);
}

/** Deleting an Event with what is in it, and with its accounts everything that can't be without them, as pefigo's database did. */
export function deleting(book: Book, event: Row<"event">): Step {
  return removing(book, [event]);
}

/** Moving an Event is one change: every date in it is days after its own. */
export function movingTo(event: Row<"event">, date: string): Step {
  return { removed: [], changed: [{ row: event, fields: { date } }] };
}
