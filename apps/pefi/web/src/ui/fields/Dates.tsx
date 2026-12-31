import { useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, dayOf } from "../../calc/day.ts";
import { count } from "../widgets.tsx";
import { shortDate } from "../format.ts";
import { Keys, Shell, SIGN_KEYS, useTyped, type FieldProps } from "./base.tsx";
import { readDate, readEventDate, showEventDate, shownDay, type Dated } from "./stored.ts";

interface DateProps extends FieldProps<string> {
  /** Whether there may be no date, which is stored as "". */
  optional?: boolean;
}

/** A year that someone is still typing is below this: 2, 20, 202. */
const WHOLE = /^[1-9]\d{3}-\d\d-\d\d$/;

/**
 * A date, stored as YYYY-MM-DD, with the device's own way of picking one. It
 * saves as soon as a whole date is picked, and where it may be left empty a
 * button takes the date away.
 */
export function DateField(props: DateProps) {
  const typed = useTyped<string>(props, (date) => date, (text) => readDate(text, props.optional));
  const pick = (value: string) => {
    typed.setText(value);
    // A picker gives a whole date at once. Someone typing gets there digit by digit, and the years on the way aren't meant.
    if (WHOLE.test(value)) typed.commit();
  };
  const none = () => {
    typed.setText("");
    typed.commit();
  };
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={props.hint}>
      <span class="field-row">
        <input {...typed.input} type="date" onInput={(e) => pick(e.currentTarget.value)} onKeyDown={typed.onEnter} />
        {props.optional && !props.disabled && props.value !== "" && (
          <button type="button" class="field-more" aria-label={`${props.label}: no date`} onClick={none}>
            ×
          </button>
        )}
      </span>
    </Shell>
  );
}

export interface EventDateProps extends Omit<FieldProps<Dated>, "value"> {
  /** The date, which is empty in an Event. */
  date: string;
  /** In an Event, the days after the Event's date. */
  offset: number | null;
  /** The Event that the entry is in, if it is in one. */
  event: Row<"event"> | undefined;
  /** Whether there may be no date. Otherwise nothing typed in an Event is the Event's own date. */
  optional?: boolean;
}

/**
 * A date of an entry that may be in an Event. Outside one it is a DateField.
 * In one it is days after the Event's date, typed as +20 or -5, or picked as
 * the date it comes to, and it shows both. It is stored as the days, with the
 * date empty, so that moving the Event moves it.
 */
export function EventDateField(props: EventDateProps) {
  const { event } = props;
  const dated: Dated = { date: props.date, offset: props.offset };
  if (!event) {
    const { check } = props;
    return <DateField {...props} value={props.date} onSave={(date) => props.onSave({ date, offset: null })} check={check && ((date) => check({ date, offset: null }))} />;
  }
  return <InEvent {...props} event={event} dated={dated} />;
}

function InEvent(props: EventDateProps & { event: Row<"event">; dated: Dated }) {
  const { event, dated } = props;
  const same = (a: Dated, b: Dated) => a.date === b.date && a.offset === b.offset;
  const typed = useTyped<Dated>({ ...props, value: dated }, (value) => showEventDate(value, event), (text) => readEventDate(text, event, props.optional), same);
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const day = shownDay(dated, event);
  /** Saves what was picked as if it had been typed, so that a reason from outside stands next to it. */
  const take = (next: Dated) => {
    typed.setText(showEventDate(next, event));
    typed.commit();
  };
  const picked = (value: string) => {
    if (WHOLE.test(value) && event.date !== "") take({ date: "", offset: dayOf(value) - dayOf(event.date) });
  };
  const away = dated.offset === null ? undefined : dated.offset === 0 ? "the day of" : `${count(Math.abs(dated.offset), "day")} ${dated.offset < 0 ? "before" : "after"}`;
  const said = day === undefined || away === undefined ? `No date. Days after ${event.name}, such as +20, or a date.` : `${shortDate(dateOf(day))}, ${away} ${event.name}`;
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={typed.dirty ? props.hint : said} class="field-event-date">
      <span class="field-row">
        <input
          ref={input}
          {...typed.input}
          inputMode="numeric"
          autocomplete="off"
          enterKeyHint="done"
          placeholder={props.optional ? "No date" : "+0"}
          onKeyDown={typed.onEnter}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            typed.input.onBlur();
          }}
        />
        <input
          type="date"
          aria-label={`${props.label}, as a date`}
          value={day === undefined ? "" : dateOf(day)}
          disabled={props.disabled}
          onInput={(e) => picked(e.currentTarget.value)}
        />
        {props.optional && !props.disabled && dated.offset !== null && (
          <button type="button" class="field-more" aria-label={`${props.label}: no date`} onClick={() => take({ date: "", offset: null })}>
            ×
          </button>
        )}
      </span>
      <Keys shown={focused} keys={SIGN_KEYS} input={input} onType={typed.setText} />
    </Shell>
  );
}
