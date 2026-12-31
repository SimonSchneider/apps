import { dateOf, dayOf, weekday } from "../calc/day.ts";
import { fromToday, longDate } from "./format.ts";
import { Icon } from "./widgets.tsx";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A whole date. A year that someone is still typing is below this: 2, 20, 202. */
export const WHOLE_DATE = /^[1-9]\d{3}-\d\d-\d\d$/;

/** When a date is, seen from today, in a word where there is one. */
function when(today: string, date: string): string {
  const days = dayOf(date) - dayOf(today);
  return days === 0 ? "today" : days === -1 ? "yesterday" : days === 1 ? "tomorrow" : fromToday(today, date);
}

interface DayPickerProps {
  date: string;
  today: string;
  onPick: (date: string) => void;
  /** Where the arrows lead when it isn't the day before and after: what they are called, and what they do. */
  steps?: { before: string; after: string; onStep: (by: 1 | -1) => void };
  class?: string;
}

/** The day that a screen is about: a step back and forth, and the device's own way of picking a date. */
export function DayPicker(props: DayPickerProps) {
  const day = dayOf(props.date);
  const step = props.steps?.onStep ?? ((by: 1 | -1) => props.onPick(dateOf(day + by)));
  return (
    <div class={`day-bar${props.class ? ` ${props.class}` : ""}`}>
      <button type="button" class="icon-button" aria-label={props.steps?.before ?? "The day before"} onClick={() => step(-1)}>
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
          onInput={(e) => WHOLE_DATE.test(e.currentTarget.value) && props.onPick(e.currentTarget.value)}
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
      <button type="button" class="icon-button" aria-label={props.steps?.after ?? "The day after"} onClick={() => step(1)}>
        <Icon name="next" />
      </button>
    </div>
  );
}
