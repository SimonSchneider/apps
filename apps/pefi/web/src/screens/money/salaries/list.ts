// What the list of Salaries says of each: what it pays this month, where to,
// and whether it is paid at all. The amounts are those of `salaries(h)`.
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../../../calc/day.ts";
import { type Household, type SalarySegment, type SalaryShown, salaries, waysOf } from "../../../calc/plans/index.ts";
import { type TaxDevice, type TaxProblem, missingTax, provisional, taxProblem } from "./tax.ts";

/**
 * Whether a Salary pays today: it is switched off, its first End has passed,
 * it has no amount yet or none that has started, or it pays.
 */
export type SalaryState = "disabled" | "ended" | "empty" | "later" | "active";

export const stateNames: Record<SalaryState, string> = { disabled: "Disabled", ended: "Ended", empty: "No amount yet", later: "Not started", active: "Active" };

/** What a Salary pays in the month of today. Each is undefined where there is none to show. */
export interface Pays {
  /** Before tax, of a Gross Salary. In a month of full parental leave it isn't paid: the föräldrapenning is. */
  gross: number | undefined;
  /** What Försäkringskassan pays before tax, in a month of full parental leave. */
  leavePay: number | undefined;
  tax: number | undefined;
  /** What reaches the account. */
  net: number | undefined;
  /** null where there is no inkomstbasbelopp to work it out by. */
  pension: number | null | undefined;
  /** Whether the month is one of full parental leave, paid by Försäkringskassan. */
  onLeave: boolean;
}

export interface SalaryLine {
  salary: Row<"salary">;
  shown: SalaryShown;
  state: SalaryState;
  /** The segment of today, of a Gross Salary that has one. */
  segment: SalarySegment | undefined;
  pays: Pays;
  /** The name of the account it is paid to. undefined for none, which pefigo calls External. */
  account: string | undefined;
  /** Its Event, if it is in one. */
  event: Row<"event"> | undefined;
  /** Why a Gross Salary has no numbers. */
  problem: TaxProblem | undefined;
  /** Whether its numbers are by an older table while a newer one is asked for. */
  provisional: boolean;
}

const none: Pays = { gross: undefined, leavePay: undefined, tax: undefined, net: undefined, pension: undefined, onLeave: false };

function paysOf(shown: SalaryShown, segment: SalarySegment | undefined): Pays {
  if (!shown.gross) return { ...none, net: shown.currentAmount };
  if (!segment) return none;
  const b = segment.breakdown;
  // The breakdown's own net and pension, as pefigo's list has them: those of the mean amount.
  return { gross: b.grossMonthly, leavePay: b.isFullParentalLeave ? b.fkSjukCompensation : undefined, tax: b.tax, net: b.netMonthly, pension: b.pensionContribution, onLeave: b.isFullParentalLeave };
}

function stateOf(h: Household, salary: Row<"salary">, shown: SalaryShown): SalaryState {
  if (salary.disabled) return "disabled";
  if (shown.end !== null && dayOf(shown.end) <= h.today) return "ended";
  // Its amounts as the plans it is shown by place them: those of Events that aren't planned are left out.
  const amounts = h.shownBy(salary.event ?? "").plans.salaries.find((s) => s.id === salary.id)?.amounts ?? [];
  if (amounts.length === 0) return "empty";
  return amounts.some((amount) => amount.start <= h.today) ? "active" : "later";
}

/** Every Salary, in pefigo's order: by name. */
export function salaryList(h: Household, device: TaxDevice): SalaryLine[] {
  const all = salaries(h);
  // Asked after the Salaries are worked out, which is when they find out what is missing.
  const missing = missingTax(h);
  const ways = waysOf(h.given);
  const rows = new Map(h.book.salary.map((row) => [row.id, row]));
  const accounts = new Map(h.book.account.map((account) => [account.id, account.name]));
  const events = new Map(h.book.event.map((event) => [event.id, event]));
  return all.flatMap((shown) => {
    const salary = rows.get(shown.id);
    if (!salary) return [];
    const segment = shown.currentSegment === null ? undefined : shown.segments?.[shown.currentSegment];
    return [
      {
        salary,
        shown,
        state: stateOf(h, salary, shown),
        segment,
        pays: paysOf(shown, segment),
        account: salary.to === null ? undefined : accounts.get(salary.to),
        event: salary.event === null ? undefined : events.get(salary.event),
        problem: shown.gross ? taxProblem(salary, shown.segmentsError, missing, device, ways) : undefined,
        provisional: shown.gross && provisional(salary, shown.segmentsError, missing, device.answers, ways),
      },
    ];
  });
}
