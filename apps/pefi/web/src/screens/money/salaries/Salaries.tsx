// The Salaries: each with what it pays this month, where to, and whether it
// is paid at all.
import type { Row } from "platform/sync/store.ts";
import { goBack, Link, usePath, useSearch } from "platform/ui/router.tsx";
import { useHousehold } from "../../../model/useHousehold.ts";
import { useCurrency, useStore } from "../../../ui/context.tsx";
import { recurrenceSaid } from "../../../ui/fields/index.ts";
import { amount } from "../../../ui/format.ts";
import { Icon, Screen } from "../../../ui/widgets.tsx";
import { TaxNotice } from "./Breakdown.tsx";
import { useTaxDevice } from "./device.ts";
import { type SalaryLine, salaryList, stateNames } from "./list.ts";
import { NewSalary } from "./NewSalary.tsx";
import type { TaxProblem } from "./tax.ts";

const LIST = "/money/salaries";
const NEW = "/money/salaries/new";

export function Salaries({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const store = useStore();
  const adding = usePath() === NEW;
  const search = useSearch();
  if (!h) return null;
  return <List economy={economy} household={h} can={store.can("editor", economy.id)} adding={adding} search={search} />;
}

function List({ economy, household, can, adding, search }: { economy: Row<"economy">; household: NonNullable<ReturnType<typeof useHousehold>>; can: boolean; adding: boolean; search: string }) {
  const device = useTaxDevice(household);
  const lines = salaryList(household, device);
  // What Skatteverket is asked is the same for every Salary, so it is said once, with one way to try again.
  const waiting = lines.find((line) => line.problem?.kind === "unreachable") ?? lines.find((line) => line.problem?.kind === "fetching");
  const add = can && (
    <Link href={NEW} class="icon-button" aria-label="Add a salary">
      <Icon name="plus" />
    </Link>
  );
  return (
    <Screen title="Salaries" back="/money" roomy action={add}>
      {lines.length === 0 ? (
        <div class="empty">
          <p>There are no salaries yet. A salary is income that comes again: what an employer pays, before or after tax.</p>
          {can && (
            <Link href={NEW} class="button primary">
              Add a salary
            </Link>
          )}
        </div>
      ) : (
        <>
          {waiting && <TaxNotice problem={waiting.problem!} salary={waiting.salary} />}
          <ul class="salary-list" aria-label="Salaries">
            {lines.map((line) => (
              <SalaryRow key={line.salary.id} line={line} />
            ))}
          </ul>
        </>
      )}
      {adding && can && <NewSalary economy={economy} eventId={new URLSearchParams(search).get("event")} onClose={() => goBack(LIST)} />}
    </Screen>
  );
}

/** Why a Gross Salary has no numbers, in the few words a row has room for. Above the list it is said in full. */
const problemSaid: Record<TaxProblem["kind"], string> = {
  place: "No kommun and församling yet",
  fetching: "Fetching the tax table…",
  unreachable: "The tax table couldn’t be fetched",
  none: "Skatteverket has no tax table for it",
};

/** A number of the month, or a dash where there is none. */
const figure = (value: number | null | undefined, currency: string | undefined): string => (value === undefined || value === null ? "–" : amount(value, currency));

function SalaryRow({ line }: { line: SalaryLine }) {
  const currency = useCurrency();
  const { salary, shown, pays, state } = line;
  const facts = [shown.gross ? "Gross" : "Net", line.account === undefined ? "External" : `to ${line.account}`, recurrenceSaid(salary.recurrence, salary.onceOffset, line.event)];
  return (
    <li class="card salary-card">
      <Link href={`${LIST}/${salary.id}`} class="salary-row">
        <span class="salary-who">
          <span class="salary-name">{salary.name || "No name"}</span>
          <small>{facts.join(" · ")}</small>
          <span class="salary-marks">
            <span class={`mark${state === "active" ? " now" : ""}`}>{stateNames[state]}</span>
            {line.event && <span class="mark left-out">{shown.inBaseline ? line.event.name || "An Event" : `Only if ${line.event.name || "its Event"} happens`}</span>}
            {pays.onLeave && <span class="mark">Föräldraledig</span>}
          </span>
        </span>
        {line.problem ? (
          <span class="salary-problem">{problemSaid[line.problem.kind]}</span>
        ) : (
          <dl class="salary-pays">
            <div class="salary-net">
              <dt>{state === "disabled" ? "Net if switched on" : shown.inBaseline ? "Net this month" : "Net it would pay"}</dt>
              <dd class="amount">{state === "active" || state === "disabled" ? figure(pays.net, currency) : "–"}</dd>
            </div>
            {shown.gross && (
              <>
                <div>
                  <dt>{pays.onLeave ? "Föräldrapenning" : "Gross"}</dt>
                  <dd class="amount">{figure(pays.onLeave ? pays.leavePay : pays.gross, currency)}</dd>
                </div>
                <div>
                  <dt>Tax</dt>
                  <dd class="amount">{figure(pays.tax, currency)}</dd>
                </div>
                <div>
                  <dt>Pension</dt>
                  <dd class="amount">{figure(pays.pension, currency)}</dd>
                </div>
              </>
            )}
          </dl>
        )}
        <Icon name="next" />
      </Link>
    </li>
  );
}
