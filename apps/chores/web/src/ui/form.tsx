import { useEffect, useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { address, type Values } from "../chores.ts";
import { show } from "../days.ts";
import { weekdays } from "../due.ts";
import { describeInterval, formatInterval, parseInterval } from "../interval.ts";
import { maxLength } from "../schema.ts";

const kinds = [
  ["days", "After a while"],
  ["on", "On certain days"],
  ["", "Once"],
] as const;
const patterns = [
  ["week", "Every week"],
  ["month", "Every month"],
  ["year", "Every year"],
] as const;

/** The fields of a chore, for making one and for changing it. */
export function ChoreForm(props: {
  chore?: Row<"chore">;
  /** How often it was done already. */
  count: number;
  now: string;
  disabled?: boolean;
  action: string;
  onSave: (values: Values) => void;
}) {
  const { chore } = props;
  const [name, setName] = useState(chore?.name ?? "");
  /** Whether something was typed as the name, so that an empty one is a mistake and not a start. */
  const [named, setNamed] = useState(false);
  const [link, setLink] = useState(chore?.link ?? "");
  const [repeat, setRepeat] = useState(chore ? chore.repeat : "days");
  const [interval, setInterval] = useState(chore?.interval ? formatInterval(chore.interval) : "");
  const [pattern = "week", ...values] = (chore?.on || "week").split(" ");
  const [kind, setKind] = useState(pattern);
  const [week, setWeek] = useState(pattern === "week" ? values : []);
  /** Whether a weekday was chosen at some time, so that none is a mistake and not a start. */
  const [picked, setPicked] = useState(false);
  const [monthday, setMonthday] = useState(pattern === "month" ? values[0]! : "");
  const [yearday, setYearday] = useState(pattern === "year" ? `${props.now.slice(0, 4)}-${values[0]}` : "");
  const [date, setDate] = useState(chore?.date ?? "");
  const [left, setLeft] = useState(chore?.times ? String(Math.max(0, chore.times - props.count)) : "");
  const first = useRef<HTMLInputElement>(null);
  // Only for a new one. The keyboard would hide the rest of one that's there.
  useEffect(() => void (chore || first.current?.focus()), []);

  const days = parseInterval(interval);
  const on =
    kind === "week"
      ? week.length > 0 && `week ${[...week].sort().join(" ")}`
      : kind === "month"
        ? /^([1-9]|[12]\d|3[01])$/.test(monthday) && `month ${monthday}`
        : /^\d{4}-\d\d-\d\d$/.test(yearday) && `year ${yearday.slice(5)}`;
  const linkOk = !link.trim() || address(link) !== undefined;
  const leftOk = !left || /^\d{1,4}$/.test(left);
  const ok = name.trim() && linkOk && (repeat === "days" ? days && leftOk : repeat === "on" ? on && leftOk : true);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        props.onSave({
          name: name.trim(),
          link: link.trim(),
          repeat,
          interval: repeat === "days" ? days! : null,
          on: repeat === "on" ? on || "" : "",
          date: repeat === "" ? date : "",
          times: repeat && left ? Number(left) + props.count : null,
        });
      }}
    >
      <fieldset disabled={props.disabled}>
        <label class="field">
          <span>Name</span>
          <input ref={first} value={name} maxLength={maxLength.chore.name} autocomplete="off" onInput={(e) => (setName(e.currentTarget.value), setNamed(true))} />
          {named && !name.trim() && <span class="hint error">A chore needs a name</span>}
        </label>
        <Choice label="Repeats" options={kinds} value={repeat} onChange={setRepeat} />
        {repeat === "days" && (
          <label class="field">
            <span>Time between</span>
            <input value={interval} placeholder="2w4d" autocomplete="off" autocapitalize="none" spellcheck={false} onInput={(e) => setInterval(e.currentTarget.value)} />
            <span class={interval && !days ? "hint error" : "hint"} aria-live="polite">
              {days ? `${describeInterval(days)}, counted from when it was last done` : "Use d, w, m and y for days, weeks, months and years, such as 10d or 2w4d"}
            </span>
          </label>
        )}
        {repeat === "on" && (
          <>
            <Choice label="Which days" options={patterns} value={kind} onChange={setKind} />
            {kind === "week" && (
              <div class="weekdays" role="group" aria-label="Weekdays">
                {weekdays.map((day, i) => {
                  const n = String(i + 1);
                  return (
                    <label key={day} class="chip">
                      <input type="checkbox" aria-label={day} checked={week.includes(n)} onChange={(e) => (setWeek(e.currentTarget.checked ? [...week, n] : week.filter((w) => w !== n)), setPicked(true))} />
                      {day.slice(0, 2)}
                    </label>
                  );
                })}
              </div>
            )}
            {kind === "week" && week.length === 0 && (
              <p class={picked ? "hint error" : "hint"} aria-live="polite">
                Choose at least one day
              </p>
            )}
            {kind === "month" && (
              <label class="field">
                <span>Day of the month</span>
                <input inputMode="numeric" value={monthday} placeholder="1" autocomplete="off" onInput={(e) => setMonthday(e.currentTarget.value.trim())} />
                <span class={monthday && !on ? "hint error" : "hint"} aria-live="polite">
                  {monthday && !on ? "Type a day from 1 to 31" : "31 is the last day of every month"}
                </span>
              </label>
            )}
            {kind === "year" && (
              <label class="field">
                <span>Date</span>
                <input type="date" value={yearday} onInput={(e) => setYearday(e.currentTarget.value)} />
                {yearday && <span class="hint">{show(yearday)}, every year</span>}
              </label>
            )}
          </>
        )}
        {repeat === "" && (
          <label class="field">
            <span>Date, if it isn’t for today</span>
            <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
          </label>
        )}
        <label class="field">
          <span>Link to a page that helps, if any</span>
          <input type="text" inputMode="url" value={link} maxLength={maxLength.chore.link} autocomplete="off" autocapitalize="none" spellcheck={false} onInput={(e) => setLink(e.currentTarget.value)} />
          {!linkOk && <span class="hint error">This isn’t an address that can be opened</span>}
        </label>
        {repeat !== "" && (
          <label class="field">
            <span>Times left, if it should end</span>
            <input inputMode="numeric" value={left} placeholder="Forever" autocomplete="off" onInput={(e) => setLeft(e.currentTarget.value.trim())} />
            {!leftOk && <span class="hint error">Type a number, or nothing</span>}
          </label>
        )}
        <button type="submit" class="primary wide" disabled={!ok}>
          {props.action}
        </button>
      </fieldset>
    </form>
  );
}

function Choice(props: { label: string; options: readonly (readonly [string, string])[]; value: string; onChange: (value: string) => void }) {
  return (
    <div class="choice" role="radiogroup" aria-label={props.label}>
      {props.options.map(([value, text]) => (
        <label key={value}>
          <input type="radio" name={props.label} checked={props.value === value} onChange={() => props.onChange(value)} />
          <span>{text}</span>
        </label>
      ))}
    </div>
  );
}
