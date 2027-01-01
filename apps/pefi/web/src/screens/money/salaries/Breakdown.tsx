// How a Salary's pay comes about: the month of today as a statement, and the
// same for every segment of a Gross Salary's time line. And what is said while
// the tax table isn't on the device.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { dateOf, dayOf } from "../../../calc/day.ts";
import type { Household, SalarySegment } from "../../../calc/plans/index.ts";
import { useCurrency } from "../../../ui/context.tsx";
import { DatedParts } from "../../../ui/fields/index.ts";
import { amount, monthYear, signedAmount } from "../../../ui/format.ts";
import { Icon } from "../../../ui/widgets.tsx";
import { retryTax } from "./device.ts";
import type { SalaryLine } from "./list.ts";
import { type Line, netStatement, statementOf } from "./statement.ts";
import type { TaxProblem } from "./tax.ts";

function shown(line: Line, currency: string | undefined): string {
  if (line.amount === null) return "–";
  return line.kind === "change" ? signedAmount(line.amount, currency) : amount(line.amount, currency);
}

/** A statement: what a month starts from, what is added and taken off, and what is paid out. */
export function Statement({ lines, label }: { lines: readonly Line[]; label: string }) {
  const currency = useCurrency();
  return (
    <table class="figures statement" aria-label={label}>
      <tbody>
        {lines.map((line) => (
          <tr key={line.id} class={`statement-${line.kind}`}>
            <th scope="row">
              {line.label}
              {line.note && <small>{line.note}</small>}
            </th>
            <td class="amount">{shown(line, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What is said in place of a Gross Salary's numbers, with a way to try again where that helps. */
export function TaxNotice({ problem, salary }: { problem: TaxProblem; salary: Row<"salary"> }) {
  const [trying, setTrying] = useState(false);
  // The table may be here for the salary, and only its column for föräldrapenning be missing.
  const leave = "leave" in problem && problem.leave;
  if (problem.kind === "fetching" || trying) {
    return (
      <p class="note tax-notice" role="status">
        <span>{leave ? "Fetching the tax on föräldrapenning from Skatteverket, which is column 5 of the tax table. The numbers come when it is here." : "Fetching the tax table from Skatteverket. The numbers come when it is here."}</span>
      </p>
    );
  }
  if (problem.kind === "place") {
    return (
      <p class="note tax-notice" role="status">
        <Icon name="warning" />
        <span>Choose the kommun and the församling: a gross salary is taxed by their table.</span>
      </p>
    );
  }
  if (problem.kind === "unreachable") {
    const retry = () => {
      setTrying(true);
      void retryTax().finally(() => setTrying(false));
    };
    return (
      <div class="note tax-notice" role="alert">
        <Icon name="warning" />
        <span>
          {leave ? "The tax on föräldrapenning, which is column 5 of the tax table, isn’t on this device yet" : "The tax table isn’t on this device yet"}, and Skatteverket can’t be reached now. It is fetched once and then kept here, so this needs a connection only the first time.
          <button type="button" class="tax-retry" onClick={retry}>
            Try again
          </button>
        </span>
      </div>
    );
  }
  return (
    <div class="note tax-notice" role="alert">
      <Icon name="warning" />
      <span>
        The tax can’t be worked out. Skatteverket has no tax table for {salary.kommun}, {salary.forsamling}: neither for the year, nor for the year before, which is used until a new one is out. It is asked again in a day.
        <small class="tax-reason">{problem.reason}</small>
      </span>
    </div>
  );
}

/** A line to More, Yearly parameters, which several of the numbers need. */
function ParamsHint({ household }: { household: Household }) {
  if (household.book.yearlyParams.length > 0) return null;
  return (
    <p class="hint">
      There are no <Link href="/more/yearly-parameters">yearly parameters</Link> yet. Without a prisbasbelopp and an inkomstbasbelopp, sick pay, VAB, föräldrapenning and the pension can’t be counted right.
    </p>
  );
}

/** What a Salary pays in the month of today, and how that comes about. */
export function ThisMonth({ line, household }: { line: SalaryLine; household: Household }) {
  const currency = useCurrency();
  const { salary, shown: paid, pays, segment } = line;
  const month = monthYear(dateOf(household.today));
  const said = saidFor(line, household);
  const lines = !paid.gross ? netStatement(paid.currentAmount) : segment ? statementOf(segment.breakdown, said(segment)) : undefined;
  const nothing = line.state === "ended" ? "It has ended: nothing is paid." : line.state === "empty" ? "It has no amount yet." : line.state === "later" ? "Its first amount hasn’t started yet." : "Nothing is paid this month.";
  return (
    <section class="card salary-now" aria-label="This month">
      <h2>{paid.inBaseline && !salary.disabled ? "Paid this month" : "Would pay this month"}</h2>
      {line.problem ? (
        <TaxNotice problem={line.problem} salary={salary} />
      ) : pays.net === undefined || (!paid.gross && line.state !== "active" && line.state !== "disabled") ? (
        <>
          <p class="figure amount">–</p>
          <p class="hint">{nothing}</p>
        </>
      ) : (
        <>
          <p class="figure amount">{amount(pays.net, currency)}</p>
          <p class="hint">
            {month}
            {pays.onLeave && " · on full parental leave"}
            {salary.disabled && " · disabled, so nothing of it is paid"}
            {line.provisional && " · by last year’s table, while this year’s is fetched"}
          </p>
          {lines && <Statement lines={lines} label={`How ${month} comes about`} />}
          {paid.gross && <ParamsHint household={household} />}
        </>
      )}
    </section>
  );
}

/** What a statement says of where the tax is from and the pension goes to, for a segment. */
function saidFor(line: SalaryLine, household: Household) {
  const { salary } = line;
  const pensionTo = salary.pension === null ? undefined : household.book.account.find((a) => a.id === salary.pension)?.name;
  return (segment: SalarySegment) => ({ taxed: segment.taxedBy, pensionTo });
}

/** The time line of a Gross Salary: every stretch in which a month pays the same, each with its statement. */
export function TimeLine({ line, household }: { line: SalaryLine; household: Household }) {
  const currency = useCurrency();
  const segments = line.shown.segments;
  const said = saidFor(line, household);
  if (!segments || segments.length === 0) return null;
  const rows = segments.map((segment) => ({ id: segment.start, segment }));
  return (
    <section class="card salary-timeline" aria-label="Time line">
      <h2>Time line</h2>
      <p class="hint parts-hint">A new stretch starts wherever an amount, an adjustment, a leave or the year’s parameters change. Each pays the same every month.</p>
      <DatedParts
        label="Time line"
        rows={rows}
        today={household.today}
        start={(row) => dayOf(row.segment.start)}
        end={(row) => (row.segment.end === null ? undefined : dayOf(row.segment.end))}
        summary={(row) => (
          <span class="amount">
            {amount(row.segment.breakdown.netMonthly, currency)}
            {row.segment.breakdown.isFullParentalLeave && <small> föräldrapenning</small>}
          </span>
        )}
      >
        {(row) => <Statement lines={statementOf(row.segment.breakdown, said(row.segment))} label={`A month from ${row.segment.start}`} />}
      </DatedParts>
    </section>
  );
}
