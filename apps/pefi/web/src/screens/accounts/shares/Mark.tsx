import type { ComponentChildren } from "preact";
import type { Row } from "platform/sync/store.ts";
import type { Book } from "../../../model/book.ts";

/** What stands at the end of a part's line, as the kit's dated parts mark theirs. */
export function Mark(props: { kind?: "now" | "left-out"; children: ComponentChildren }) {
  return <span class={`mark${props.kind ? ` ${props.kind}` : ""}`}>{props.children}</span>;
}

/**
 * For a part that the account's numbers leave out: the name of its Event,
 * which isn't planned. An account of an unplanned Event is shown as with that
 * Event planned, so its parts in that Event count on its page.
 */
export function leftOutBy(book: Book, account: Row<"account">, part: { event: string | null }): string | undefined {
  if (part.event === null || part.event === account.event) return undefined;
  const event = book.event.find((e) => e.id === part.event);
  return event?.unplanned ? event.name || "its Event" : undefined;
}
