import { dateOf, dayOf, weekday } from "../../calc/day.ts";
import { fromToday, longDate } from "../../ui/format.ts";
import { Icon } from "../../ui/widgets.tsx";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A year that someone is still typing is below this: 2, 20, 202. */
const WHOLE = /^[1-9]\d{3}-\d\d-\d\d$/;

/** When a date is, seen from today, in a word where there is one. */
function when(today: string, date: string): string {
  const days = dayOf(date) - dayOf(today);
  return days === 0 ? "today" : days === -1 ? "yesterday" : days === 1 ? "tomorrow" : fromToday(today, date);
}

/** The day that the check-in is about: a step back and forth, and the device's own way of picking a date. */
export function DayPicker(props: { date: string; today: string; onPick: (date: string) => void }) {
  const day = dayOf(props.date);
  return (
    <div class="day-bar">
      <button type="button" class="icon-button" aria-label="The day before" onClick={() => props.onPick(dateOf(day - 1))}>
        <Icon name="back" />
      </button>
      <label class="day-pick">
        <strong>{longDate(props.date)}</strong>
        <small>
          {WEEKDAYS[weekday(day)]}, {when(props.today, props.date)}
        </small>
        <input
          type="date"
          aria-label="Day"
          value={props.date}
          onInput={(e) => WHOLE.test(e.currentTarget.value) && props.onPick(e.currentTarget.value)}
          // A phone opens its picker by itself. A computer does only on the small calendar, which isn't seen here.
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              // It is already open, or the browser has none.
            }
          }}
        />
      </label>
      <button type="button" class="icon-button" aria-label="The day after" onClick={() => props.onPick(dateOf(day + 1))}>
        <Icon name="next" />
      </button>
    </div>
  );
}
