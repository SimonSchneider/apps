// The time line of the Future: a strip that shows how far ahead things are,
// and under it every Event and Special Date on its day.
import { Link } from "platform/ui/router.tsx";
import { dateOf, type Day } from "../../calc/day.ts";
import type { Book } from "../../model/book.ts";
import { painted } from "../../ui/charts/colors.ts";
import { paintOf } from "../../ui/fields/index.ts";
import { fromToday, shortDate } from "../../ui/format.ts";
import { Icon } from "../../ui/widgets.tsx";
import { entriesIn, glance, pageOf } from "./events/entries.ts";
import { type Moment, type Strip, byYear } from "./timeline.ts";

/** Where the Special Dates are, seen from the Future. */
export const DATES = "/future/special-dates";

/** The sign of a moment: a dot for an Event, filled when it is planned, and a diamond in its color for a Special Date. */
function Glyph({ book, moment }: { book: Book; moment: Moment }) {
  if (moment.special) return <span {...painted(paintOf(book.specialDate, moment.special), "glyph special")} />;
  return <span class={`glyph ${moment.event?.unplanned ? "unplanned" : "planned"}`} />;
}

/** What is ahead along a line from today, each at its distance. The rows under it say the same in words. */
export function StripLine({ book, strip }: { book: Book; strip: Strip }) {
  const left = (at: number) => ({ left: `${(at * 100).toFixed(3)}%` });
  return (
    <div class="strip" aria-hidden="true">
      <div class="strip-line">
        {strip.ticks.map((tick) => (
          <span key={tick.year} class="strip-tick" style={left(tick.at)}>
            <span>{tick.year}</span>
          </span>
        ))}
        <span class="strip-tick today" style={left(0)}>
          <span>Today</span>
        </span>
        {strip.marks.map(({ moment, at }) => (
          <span key={`${moment.kind} ${moment.id}`} class="strip-mark" style={left(at)}>
            <Glyph book={book} moment={moment} />
          </span>
        ))}
      </div>
    </div>
  );
}

function MomentRow({ book, moment, today }: { book: Book; moment: Moment; today: Day }) {
  const when = moment.date === "" ? "No date" : `${shortDate(moment.date)}, ${fromToday(dateOf(today), moment.date)}`;
  const event = moment.event;
  const adds = event ? glance(entriesIn(book, event)) : undefined;
  return (
    <li>
      <Link href={event ? pageOf.event(event.id) : DATES} class="row-link moment">
        <Glyph book={book} moment={moment} />
        <span class="moment-text">
          <span class="moment-name">
            {moment.name || "No name"}
            {event && <span class={`mark ${event.unplanned ? "unplanned" : "planned"}`}>{event.unplanned ? "Unplanned" : "Planned"}</span>}
          </span>
          <small>{when}</small>
          {event ? <small>{adds === "" ? "Adds nothing yet" : `Adds ${adds}`}</small> : <small>Special Date</small>}
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** Moments under the year each is in. */
export function Moments({ book, moments, today, label }: { book: Book; moments: readonly Moment[]; today: Day; label: string }) {
  return (
    <div class="moments" role="group" aria-label={label}>
      {byYear(moments).map(({ year, moments: own }) => (
        <section key={year} aria-label={String(year)}>
          <h3>{own[0]!.date === "" ? "No date" : year}</h3>
          <ul>
            {own.map((moment) => (
              <MomentRow key={`${moment.kind} ${moment.id}`} book={book} moment={moment} today={today} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
