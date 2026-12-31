// What the Event's page changes in more than one place at once: taking an
// entry out of the Event, deleting the Event with what is in it or without,
// and moving it. Each is a Step of ui/edit.ts, made and undone as one.
import type { Row } from "platform/sync/store.ts";
import type { Book, Kind } from "../../../model/book.ts";
import { type Step, dissolving, movedDates, moving, removing } from "../../../ui/edit.ts";
import { clashError } from "../../accounts/shares/checks.ts";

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
 * Baseline (undefined), or nothing when it does. An End leaves its Event from
 * its own page only, as in pefigo (ADR 0009, 0010).
 */
export function refusal(book: Book, row: AnyRow, to: Row<"event"> | undefined): string | undefined {
  if (row.type === "transferEnd" || row.type === "salaryEnd" || row.type === "billEnd") return "An End is changed on the page of what it ends.";
  if (row.type === "shareChange") {
    const change = row as Row<"shareChange">;
    const from = book.event.find((e) => e.id === change.event);
    const moved = movedDates(change, from, to) as { date?: string; offset?: number | null };
    return clashError(book, change, { date: moved.date ?? "", offset: moved.offset ?? null, event: to?.id ?? null });
  }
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

/** Why what is in an Event can't all join the Baseline, or nothing when it can. */
export function keepingRefusal(book: Book, event: Row<"event">): string | undefined {
  // As every share change would be where it is going by then.
  const after = { shareChange: book.shareChange.map((c) => (c.event === event.id ? { ...c, ...(movedDates(c, event, undefined) as object) } : c)) } as Pick<Book, "shareChange">;
  for (const change of after.shareChange) {
    if (book.shareChange.find((c) => c.id === change.id)?.event !== event.id) continue;
    const clash = clashError(after, change, change);
    if (clash !== undefined) return "Two share changes of one account would be on the same day, and pefigo keeps one a day. Move or delete one of them first.";
  }
  return undefined;
}

/** Deleting an Event with what is in it, and with its accounts everything that can't be without them, as pefigo's database did. */
export function deleting(book: Book, event: Row<"event">): Step {
  return removing(book, [event]);
}

/** Moving an Event is one change: every date in it is days after its own. */
export function movingTo(event: Row<"event">, date: string): Step {
  return { removed: [], changed: [{ row: event, fields: { date } }] };
}
