import { useId, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, dayOf, today as deviceToday, type Day } from "../../calc/day.ts";
import { validPattern } from "../../calc/pattern.ts";
import { monthName, shortDate } from "../format.ts";
import { Shell, useReport, type FieldProps } from "./base.tsx";
import { EventDateField } from "./Dates.tsx";
import { listed, monthsOf, nextDates, readPattern, readTyped, switchTo, writePattern, type Choice, type ChoiceKind } from "./pattern.ts";

const kinds: { kind: ChoiceKind; name: string }[] = [
  { kind: "never", name: "Never" },
  { kind: "daily", name: "Every day" },
  { kind: "monthly", name: "Every month" },
  { kind: "everyN", name: "Every few months" },
  { kind: "yearly", name: "Every year" },
  { kind: "once", name: "Once" },
  { kind: "typed", name: "As a pattern" },
];

const days = Array.from({ length: 31 }, (_, i) => i + 1);
const months = Array.from({ length: 12 }, (_, i) => i + 1);

/** 1st, 2nd, 3rd, 25th. */
const nth = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

export interface PatternProps extends FieldProps<string> {
  /** Leaves out "Once", for what has to come again, such as the days a forecast reports. */
  recurring?: boolean;
  /**
   * For a pattern that may be left out, such as the days an account pays its
   * growth out on: adds the choice "Never", which is stored as the empty text,
   * and is what an empty pattern is read as.
   */
  optional?: boolean;
  /** The day the next dates are counted from. The device's own today if it isn't given. */
  today?: Day;
}

/**
 * The days something happens on, as a date pattern such as *-*-25. People
 * choose how often and on which day, or type the pattern out, and see the next
 * three dates it gives. Any stored pattern is read back into its choice, and
 * what fits none of them is shown as typed. Every choice saves at once.
 */
export function PatternField(props: PatternProps) {
  const { check } = props;
  return (
    <Picker
      {...props}
      refuse={(fields) => (check && fields.recurrence !== undefined ? check(fields.recurrence) : undefined)}
      write={(fields) => fields.recurrence !== undefined && props.onSave(fields.recurrence)}
    />
  );
}

/** What a picker writes: only what changed. */
type Written = { recurrence?: string; onceOffset?: number | null };

/** One date in place of a recurrence, where the entry is in an Event. */
interface Once {
  event: Row<"event">;
  offset: number | null;
}

function Picker(
  props: Omit<PatternProps, "onSave" | "check"> & {
    write: (fields: Written) => void;
    /** The reason from outside why this can't be written, if there is one. */
    refuse: (fields: Written) => string | undefined;
    once?: Once | undefined;
  },
) {
  const id = useId();
  const today = props.today ?? deviceToday();
  // What is stored decides, unless the pattern is being typed, or was just asked to be.
  const [typing, setTyping] = useState<string>();
  const [asTyped, setAsTyped] = useState(false);
  // Why what was typed isn't a pattern.
  const [unread, setUnread] = useState<string>();
  // A choice that was refused from outside stays chosen, with the reason, for as long as the same is stored.
  const [refused, setRefused] = useState<{ choice: Choice; reason: string; over: string }>();
  const inEventOnce = props.once !== undefined && props.value === "";
  const stored: Choice = inEventOnce ? { kind: "once", date: "" } : readPattern(props.value, props.optional);
  const kept = refused?.over === props.value ? refused : undefined;
  const error = unread ?? kept?.reason;
  useReport(id, error !== undefined);
  const choice: Choice = kept?.choice ?? (asTyped && stored.kind !== "typed" ? { kind: "typed", pattern: props.value } : stored);
  /** Writes what changed, unless it is refused from outside. */
  const write = (fields: Written, as: Choice): boolean => {
    const reason = Object.keys(fields).length > 0 ? props.refuse(fields) : undefined;
    setUnread(undefined);
    setRefused(reason === undefined ? undefined : { choice: as, reason, over: props.value });
    if (reason !== undefined) return false;
    if (Object.keys(fields).length > 0) props.write(fields);
    return true;
  };
  const save = (next: Choice) => {
    setAsTyped(next.kind === "typed");
    setTyping(undefined);
    if (next.kind === "once" && props.once) {
      // In an Event, once is days after it: the Event's own day to start with.
      write(inEventOnce ? {} : { recurrence: "", onceOffset: props.once.offset ?? 0 }, next);
      return;
    }
    const pattern = writePattern(next);
    const written: Written = {};
    if (pattern !== props.value) written.recurrence = pattern;
    if (props.once && props.once.offset !== null) written.onceOffset = null;
    write(written, next);
  };
  const commitTyped = () => {
    if (typing === undefined) return;
    // Where it may be left out, nothing typed is never.
    if (props.optional && typing.trim() === "") return save({ kind: "never" });
    let pattern: string;
    try {
      pattern = readTyped(typing);
    } catch (err) {
      setUnread((err as Error).message);
      return;
    }
    // What is refused stays as it was typed.
    if (write(pattern === props.value ? {} : { recurrence: pattern }, { kind: "typed", pattern })) setTyping(undefined);
  };
  const offered = kinds.filter((k) => !(props.recurring && k.kind === "once") && (props.optional || k.kind !== "never"));
  // The dates are those of what the field shows, which a refused choice isn't stored as.
  const shown = kept ? writePattern(kept.choice) : props.value;
  const next = inEventOnce ? [] : nextDates(shown, today);
  const disabled = props.disabled;
  return (
    <Shell id={id} label={props.label} error={error} hint={props.hint} class="field-pattern">
      <span class="field-row wrap">
        <select id={id} value={choice.kind} disabled={disabled} onChange={(e) => save(switchTo(e.currentTarget.value as ChoiceKind, stored, today))}>
          {offered.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.name}
            </option>
          ))}
        </select>
        {choice.kind === "everyN" && (
          <select aria-label={`${props.label}: how many months`} value={choice.n} disabled={disabled} onChange={(e) => save({ ...choice, n: Number(e.currentTarget.value) })}>
            {[2, 3, 4, 6, 12].concat([2, 3, 4, 6, 12].includes(choice.n) ? [] : [choice.n]).sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                every {nth(n)} month
              </option>
            ))}
          </select>
        )}
        {choice.kind === "yearly" && (
          <select aria-label={`${props.label}: month`} value={choice.month} disabled={disabled} onChange={(e) => save({ ...choice, month: Number(e.currentTarget.value) })}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        )}
        {(choice.kind === "monthly" || choice.kind === "everyN" || choice.kind === "yearly") && (
          <select aria-label={`${props.label}: day`} value={choice.day} disabled={disabled} onChange={(e) => save({ ...choice, day: Number(e.currentTarget.value) })}>
            {days.map((d) => (
              <option key={d} value={d}>
                on the {nth(d)}
              </option>
            ))}
          </select>
        )}
        {choice.kind === "once" && !inEventOnce && (
          <input
            type="date"
            aria-label={`${props.label}: date`}
            value={choice.date}
            disabled={disabled}
            onInput={(e) => /^[1-9]\d{3}-\d\d-\d\d$/.test(e.currentTarget.value) && save({ kind: "once", date: e.currentTarget.value })}
          />
        )}
        {choice.kind === "typed" && (
          <input
            aria-label={`${props.label}: pattern`}
            class="field-code"
            value={typing ?? choice.pattern}
            disabled={disabled}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            placeholder="*-*-25"
            aria-invalid={error !== undefined}
            onInput={(e) => (setTyping(e.currentTarget.value), setUnread(undefined), setRefused(undefined))}
            onBlur={commitTyped}
            onKeyDown={(e) => e.key === "Enter" && commitTyped()}
          />
        )}
      </span>
      {inEventOnce && props.once && (
        <EventDateField
          label="When"
          date=""
          offset={props.once.offset}
          event={props.once.event}
          disabled={disabled}
          check={(dated) => props.refuse({ onceOffset: dated.offset })}
          onSave={(dated) => props.write({ onceOffset: dated.offset })}
        />
      )}
      {!inEventOnce && choice.kind !== "never" && <small class="field-next">{said(choice, shown, next)}</small>}
    </Shell>
  );
}

/** What a pattern comes to, in a line: its next dates, and what is special about it. */
function said(choice: Choice, pattern: string, next: string[]): string {
  if (!validPattern(pattern)) return pattern === "" ? "Not set." : "This isn’t a pattern, so it gives no dates.";
  if (choice.kind === "once") return next.length > 0 ? `On ${shortDate(next[0]!)}.` : "That day has passed.";
  if (next.length === 0) return "No day in the next hundred years matches.";
  const dates = `Next: ${next.map(shortDate).join(", ")}.`;
  const short = "day" in choice && choice.day > 28 ? ` Months without a ${choice.day}${choice.day === 31 ? "st" : "th"} are skipped.` : "";
  if (choice.kind === "everyN") return `In ${listed(monthsOf(choice.n))}. ${dates}${short}`;
  return dates + short;
}

export interface RecurrenceProps extends Omit<PatternProps, "value" | "onSave" | "recurring" | "optional" | "check"> {
  /** The date pattern. Empty for one date in an Event. */
  recurrence: string;
  /** In an Event, the days after the Event's date of something that happens once. */
  onceOffset: number | null;
  /** The Event that the entry is in, if it is in one. */
  event: Row<"event"> | undefined;
  /** Gets only what changed. */
  onSave: (fields: { recurrence?: string; onceOffset?: number | null }) => void;
  /** The reason from outside why it can't be saved, as every field's `check`. It sees both as they would be stored. */
  check?: ((next: { recurrence: string; onceOffset: number | null }) => string | undefined) | undefined;
}

/**
 * The recurrence of a Transfer Template or a Salary: a PatternField, in which
 * "Once" inside an Event is days after the Event's date. That is stored in
 * onceOffset, with the recurrence empty.
 */
export function RecurrenceField(props: RecurrenceProps) {
  const { event, check } = props;
  const refuse = (fields: Written) =>
    check?.({ recurrence: fields.recurrence ?? props.recurrence, onceOffset: fields.onceOffset !== undefined ? fields.onceOffset : props.onceOffset });
  return <Picker {...props} value={props.recurrence} write={props.onSave} refuse={refuse} once={event && { event, offset: props.onceOffset }} />;
}

/** The date that something in an Event happens once on, for whoever lists it. */
export function onceDate(recurrence: string, onceOffset: number | null, event: { date: string } | undefined): string | undefined {
  if (event) return recurrence === "" && onceOffset !== null && event.date !== "" ? dateOf(dayOf(event.date) + onceOffset) : undefined;
  const choice = readPattern(recurrence);
  return choice.kind === "once" ? choice.date : undefined;
}
