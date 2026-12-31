// What an unplanned Event would do. The Baseline leaves it out of every
// number, so the forecast with it and without it is where that shows: here
// as how the Net Worth ends, and on the Forecast page as the whole of it.
import { useMemo } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import type { Row } from "platform/sync/store.ts";
import { dateOf } from "../../../calc/day.ts";
import { useForecasts } from "../../../forecast/useForecast.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { amount, shortDate, signedAmount } from "../../../ui/format.ts";
import { Icon } from "../../../ui/widgets.tsx";
import { overviewForecast } from "../../overview/chart.ts";
import { askedWith, differenceOf } from "./would.ts";

/** The Forecast page with an Event that isn't planned: it shows the forecast with it and without. */
export const forecastWith = (eventId: string): string => `/future/forecast?with=${encodeURIComponent(eventId)}`;

const isDate = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text);

/** How the Net Worth ends with the Event and without, at the end of the forecast on the Overview. */
function Worth({ event }: { event: Row<"event"> }) {
  const h = useHousehold();
  const wanted = useMemo(() => (h ? overviewForecast(h) : undefined), [h]);
  const asked = wanted && "asked" in wanted && isDate(event.date) ? wanted.asked : undefined;
  const withIt = useMemo(() => asked && askedWith(asked, event.id, event.date), [asked, event.id, event.date]);
  const [without, planned] = useForecasts([asked, withIt]);
  if (!h) return null;
  const currency = h.book.economy.currency || undefined;
  if (wanted && "problem" in wanted) {
    return (
      <p class="hint would-worth">
        What it would do to the Net Worth shows here once the forecast on the Overview can be worked out. {wanted.problem.text}{" "}
        {wanted.problem.link && <Link href={wanted.problem.link.href}>{wanted.problem.link.text}</Link>}
      </p>
    );
  }
  if (!asked) return null;
  const error = without!.error ?? planned!.error;
  if (error !== undefined) return <p class="hint would-worth">What it would do to the Net Worth can’t be worked out: {error}</p>;
  const difference = differenceOf(without!.points, planned!.points);
  if (!difference) {
    return (
      <p class="hint would-worth" role="status">
        Working out what it would do to the Net Worth…
      </p>
    );
  }
  return (
    <>
      <dl class="facts would-worth" aria-label="What it would do to the Net Worth">
        <dt>Net Worth on {shortDate(dateOf(difference.day))} with it</dt>
        <dd class="amount">{amount(difference.with, currency)}</dd>
        <dt>Without it</dt>
        <dd class="amount">{amount(difference.without, currency)}</dd>
        <dt>The difference</dt>
        <dd class="amount">{signedAmount(difference.more, currency)}</dd>
      </dl>
      <p class="hint">What the forecast on the Overview expects on its last day.</p>
    </>
  );
}

export function WouldDo({ event }: { event: Row<"event"> }) {
  return (
    <div class="would">
      <Worth event={event} />
      <Link href={forecastWith(event.id)} class="row-link would-do">
        <span>
          See the forecast with it
          <small>Next to the forecast as it is, without {event.name || "it"}.</small>
        </span>
        <Icon name="next" />
      </Link>
    </div>
  );
}
