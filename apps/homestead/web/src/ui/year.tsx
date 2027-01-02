// The year at a glance: a column for each month, with a mark for each thing that
// was done and each that's to do. Tapping one shows what they are.
import { formatDay } from "platform/days.ts";
import { monthName } from "../say.ts";
import type { Month } from "../upkeep.ts";
import { words } from "../words.ts";
import { Icon } from "./widgets.tsx";

/** How many marks fit in a column. If there are more, the last says how many. */
const FITS = 6;

function Column({ month: { month, done, expected }, chosen, current, onChoose }: { month: Month; chosen: boolean; current: boolean; onChoose: () => void }) {
  const count = done.length + expected.length;
  const marks = [...done.map(() => "mark done"), ...expected.map(() => "mark")];
  const shown = count > FITS ? marks.slice(0, FITS - 1) : marks;
  const label = [monthName(month), words.upkeep.counts(expected.length, done.length)].filter((part) => part).join(": ");
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={chosen} aria-current={current ? "date" : undefined} onClick={onChoose}>
      {count > FITS && <small>+{count - shown.length}</small>}
      {shown.toReversed().map((mark, i) => (
        <span key={i} class={mark} />
      ))}
      <span class="letter">{formatDay(`${month}-01`, words.locale, { month: "narrow" })}</span>
    </button>
  );
}

export function YearChart(props: {
  year: string;
  months: readonly Month[];
  /** The month that was tapped. */
  chosen: string | undefined;
  now: string;
  /** The first year with something in the log. */
  first: string;
  onChoose: (chosen: string) => void;
}) {
  const { year, months, chosen, now, onChoose } = props;
  const t = words.upkeep;
  const sum = (of: "done" | "expected") => months.reduce((sum, month) => sum + month[of].length, 0);
  const by = (years: number) => String(Number(year) + years);
  return (
    <section class="glance" aria-label={year}>
      <div class="glance-head">
        <button type="button" class="icon-button" aria-label={t.yearBefore} disabled={year <= props.first} onClick={() => onChoose(by(-1))}>
          <Icon name="back" />
        </button>
        <h2>{year}</h2>
        {/* One year ahead is as far as anyone plans, and as far as this is worth guessing. */}
        <button type="button" class="icon-button" aria-label={t.yearAfter} disabled={year > now.slice(0, 4)} onClick={() => onChoose(by(1))}>
          <Icon name="next" />
        </button>
      </div>
      <div class="months">
        {months.map((month) => (
          <Column key={month.month} month={month} chosen={month.month === chosen} current={month.month === now.slice(0, 7)} onChoose={() => onChoose(month.month === chosen ? year : month.month)} />
        ))}
      </div>
      <p class="legend">
        <span>
          <span class="mark" /> {t.marks.expected} {sum("expected")}
        </span>
        <span>
          <span class="mark done" /> {t.marks.done} {sum("done")}
        </span>
      </p>
    </section>
  );
}
