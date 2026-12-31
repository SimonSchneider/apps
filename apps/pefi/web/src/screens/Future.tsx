// The Future: the Events and the Special Dates on one time line, and the way
// to the Forecast.
import type { Row } from "platform/sync/store.ts";
import { goBack, Link, usePath } from "platform/ui/router.tsx";
import { useHousehold } from "../model/useHousehold.ts";
import { useStore } from "../ui/context.tsx";
import { shortDate } from "../ui/format.ts";
import { Icon, RowLink, Screen, count } from "../ui/widgets.tsx";
import { NewEvent } from "./future/events/NewEvent.tsx";
import { DATES, Moments, StripLine } from "./future/Timeline.tsx";
import { stripOf, timelineOf } from "./future/timeline.ts";

export const NEW_EVENT = "/future/events/new";
export const FORECAST = "/future/forecast";

export function Future({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const store = useStore();
  const adding = usePath() === NEW_EVENT;
  if (!h) return null;
  const { book, today } = h;
  const can = store.can("editor", economy.id);
  const { ahead, earlier } = timelineOf(book, today);
  const strip = stripOf(ahead, today);
  // The last Special Date is where the forecast on the overview ends.
  const last = [...book.specialDate].filter((d) => d.date !== "").sort((a, b) => (a.date < b.date ? -1 : 1)).at(-1);
  const dates = book.specialDate.length === 0 ? "None yet. Without one, the overview has no forecast." : `${count(book.specialDate.length, "date")}. The overview’s forecast runs until ${last ? `${last.name || "the last"}, ${shortDate(last.date)}` : "the last"}.`;
  const add = can && (
    <Link href={NEW_EVENT} class="icon-button" aria-label="Add an Event">
      <Icon name="plus" />
    </Link>
  );
  return (
    <Screen title="Future" roomy action={add}>
      <div class="future">
        <nav class="card future-ways" aria-label="Future">
          <ul class="rows">
            <RowLink href={FORECAST} name="Forecast" text="Every balance from the latest one on, by group, horizon and band." />
            <RowLink href={DATES} name="Special Dates" text={dates} />
          </ul>
        </nav>
        <div class="future-line">
          <section class="card" aria-label="From today">
            <h2>From today</h2>
            {strip ? (
              <>
                <StripLine book={book} strip={strip} />
                <Moments book={book} moments={ahead} today={today} label="Ahead" />
              </>
            ) : (
              <div class="empty">
                <p>
                  Nothing is ahead yet. An Event groups what changes around one date, such as buying an apartment: its accounts, transfers, salaries and bills. Moving the Event moves all of them.
                </p>
              </div>
            )}
            {can && (
              <Link href={NEW_EVENT} class="button wide">
                <Icon name="plus" /> Add an Event
              </Link>
            )}
          </section>
          {earlier.length > 0 && (
            <section class="card" aria-label="Earlier">
              <h2>Earlier</h2>
              <Moments book={book} moments={earlier} today={today} label="Before today" />
            </section>
          )}
        </div>
      </div>
      {adding && <NewEvent economy={economy} onClose={() => goBack("/future")} />}
    </Screen>
  );
}
