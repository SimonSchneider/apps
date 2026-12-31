// A month of a Salary as a statement to hold against a payslip: from the
// gross, line by line, to what is paid out. Every amount is the Salary
// Breakdown's (calc/plans): nothing is worked out here but the sign a line is
// shown with.
import type { SegmentBreakdown } from "../../../calc/plans/index.ts";
import type { TaxedBy } from "../../../calc/tax.ts";
import { taxedBySaid } from "./tax.ts";

/**
 * What a line is: what the statement starts from, something added or taken
 * off, a sum so far, what is paid out, or something beside it that the pay
 * doesn't include.
 */
export type LineKind = "from" | "change" | "sum" | "paid" | "beside";

export interface Line {
  id: string;
  label: string;
  /** What the line is, in a few words. */
  note?: string;
  /** For a change, what it adds: below zero when it takes off. null for an amount there isn't, such as a pension without an inkomstbasbelopp. */
  amount: number | null;
  kind: LineKind;
}

/** What the lines say about where the money goes, which the statement can't know itself. */
export interface Said {
  taxed?: TaxedBy | undefined;
  /** The name of the account the pension contribution is paid into. */
  pensionTo?: string | undefined;
}

/** Why a month of full parental leave is taxed by another column than a month of salary. */
const LEAVE_TAX = "The tax on föräldrapenning: more than on a salary of the same size, as it gives no jobbskatteavdrag.";

function leaveTaxSaid(taxed: TaxedBy | undefined): string {
  if (taxed === undefined) return LEAVE_TAX;
  const table = taxedBySaid(taxed, 5);
  return `${table}${table.endsWith(".") ? "" : "."} ${LEAVE_TAX}`;
}

function pension(b: SegmentBreakdown, said: Said): Line {
  if (b.pensionContribution === null) {
    return { id: "pension", label: "Pension (ITP1)", note: "No inkomstbasbelopp for this time under More, Yearly parameters, so none is worked out.", amount: null, kind: "beside" };
  }
  const to = said.pensionTo === undefined ? "Not paid into any account here." : `Into ${said.pensionTo}.`;
  return { id: "pension", label: "Pension (ITP1)", note: `Paid by the employer on top of the salary. ${to}`, amount: b.pensionContribution, kind: "beside" };
}

/**
 * The statement of a month of a Gross Salary. Like pefigo's, it leaves out
 * the lines that are zero. A month of full parental leave has only what
 * Försäkringskassan pays, and the tax on that.
 */
export function statementOf(b: SegmentBreakdown, said: Said = {}): Line[] {
  if (b.isFullParentalLeave) {
    return [
      { id: "gross", label: "Gross salary", note: "Not paid while on leave. The föräldrapenning is counted from it.", amount: b.grossMonthly, kind: "beside" },
      { id: "fk", label: "Föräldrapenning", note: "From Försäkringskassan, for the days a week at sjukpenningnivå, before tax.", amount: b.fkSjukCompensation, kind: "from" },
      { id: "tax", label: "Tax", note: leaveTaxSaid(said.taxed), amount: -b.tax, kind: "change" },
      { id: "net", label: "Paid out", amount: b.netMonthly, kind: "paid" },
      pension(b, said),
    ];
  }
  const lines: Line[] = [{ id: "gross", label: "Gross salary", amount: b.grossMonthly, kind: "from" }];
  const change = (id: string, label: string, note: string, adds: number) => {
    if (adds !== 0) lines.push({ id, label, note, amount: adds, kind: "change" });
  };
  change("vacation", "Semestertillägg", "0,8 % of the salary for each vacation day, spread over the year.", b.vacationSupplement);
  change("sick", "Sick leave", "A karensavdrag each time, and sjuklön at 80 % for the other days.", -b.sickPayDeduction);
  change("vab", "VAB", "No salary for those days, less the tillfällig föräldrapenning for them.", -b.vabDeduction);
  change("parental", "Föräldraledighet", "The salary of the work days off, less the föräldrapenning from Försäkringskassan.", -b.partialParentalDeduction);
  if (lines.length > 1) lines.push({ id: "adjusted", label: "Before tax", amount: b.adjustedGross, kind: "sum" });
  lines.push({ id: "tax", label: "Tax", ...(said.taxed && { note: `${taxedBySaid(said.taxed)}` }), amount: -b.tax, kind: "change" });
  lines.push({ id: "net", label: "Net", amount: b.netMonthly, kind: "paid" });
  lines.push(pension(b, said));
  return lines;
}

/** The statement of a net Salary, which is paid as it is typed: pefi works out no tax on it. */
export function netStatement(amount: number): Line[] {
  return [{ id: "net", label: "Net", note: "A net salary is paid as it is typed. No tax is worked out.", amount, kind: "paid" }];
}

/** What the lines up to the one that is paid out add up to: the same as that line, if the statement is whole. */
export function added(lines: readonly Line[]): number {
  let sum = 0;
  for (const line of lines) {
    if (line.kind === "paid") break;
    if (line.kind === "from" || line.kind === "change") sum += line.amount ?? 0;
  }
  return sum;
}
