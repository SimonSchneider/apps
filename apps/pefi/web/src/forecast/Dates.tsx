// Every Special Date and Event in the time a chart shows, as a list that
// opens under it: also those that are too close together for the chart to
// name them all.
import { Link } from "platform/ui/router.tsx";
import { painted } from "../ui/charts/colors.ts";
import { fromToday, shortDate } from "../ui/format.ts";
import { count } from "../ui/widgets.tsx";
import type { Dated } from "./dates.ts";

export function Dates({ dates, today }: { dates: readonly Dated[]; today: string }) {
  if (dates.length === 0) return null;
  const special = dates.filter((d) => !d.event).length;
  const events = dates.length - special;
  const what = [special > 0 && count(special, "Special Date"), events > 0 && count(events, "Event")].filter(Boolean).join(" and ");
  return (
    <details class="forecast-dates">
      <summary>{what}</summary>
      <ul>
        {dates.map((d, i) => (
          <li key={i}>
            <span {...painted({ color: d.color || "var(--muted)", own: d.color.startsWith("#"), second: false }, "swatch")} />
            <span class="forecast-date-name">
              {d.name || "No name"}
              <small>{d.event ? "Event" : "Special Date"}</small>
            </span>
            <span class="forecast-date-when">
              {shortDate(d.date)}
              <small>{fromToday(today, d.date)}</small>
            </span>
          </li>
        ))}
      </ul>
      <p class="hint">
        <Link href="/future/special-dates">Special Dates</Link> · <Link href="/future">Events</Link>
      </p>
    </details>
  );
}
