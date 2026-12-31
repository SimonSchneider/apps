// What to say of the Tax Table a Gross Salary is taxed by, and while the
// device doesn't have it. The tables are Skatteverket's, fetched when a
// calculation first asks for one and kept on the device (tax/device.ts).
import type { Household } from "../../../calc/plans/index.ts";
import { type TaxColumn, type TaxedBy, type TaxHome, taxTableNumber } from "../../../calc/tax.ts";
import { PEFI, type Ways } from "../../../calc/ways.ts";
import { type TaxAnswers, type TaxQuestion, rateKey } from "../../../tax/answers.ts";

/**
 * "Table 31 of 2025, column 1", and why it is that one where it isn't the
 * segment's own year's. Column 1 is the tax on a salary, and column 5 that on
 * föräldrapenning.
 */
export function taxedBySaid(by: TaxedBy, column: TaxColumn = 1): string {
  const table = `Table ${by.table} of ${by.year}, column ${column}`;
  if (by.insteadOf !== undefined) return `${table}. Skatteverket has none for ${by.insteadOf} yet.`;
  return by.later ? `${table}: this year’s, until the later ones are out.` : table;
}

/** What a Household's calculations asked of Skatteverket's data that the device didn't have. Ask after they have run. */
export function missingTax(h: Household): readonly TaxQuestion[] {
  const tax = h.given.tax as { missing?: readonly TaxQuestion[] };
  return tax.missing ?? [];
}

/** The questions among them that are about the tax of one home: its tax rate, or the table that goes with it, by the ways the Household counts by. */
export function waitingFor(home: TaxHome, missing: readonly TaxQuestion[], answers: TaxAnswers, ways: Ways = PEFI): TaxQuestion[] {
  return missing.filter((question) => {
    if ("home" in question) return question.home.kommun === home.kommun && question.home.forsamling === home.forsamling && question.home.churchMember === home.churchMember;
    try {
      return taxTableNumber(answers.rates[rateKey(home, question.year)] ?? undefined, home.churchMember, ways.halfRateRoundsUp) === question.table;
    } catch {
      return false;
    }
  });
}

/**
 * Why a Gross Salary has no numbers, as far as it is about its tax:
 *
 * - `place`: it has no kommun or församling to look its table up by.
 * - `fetching`: the table isn't on the device yet, and Skatteverket is being asked.
 * - `unreachable`: it isn't, and Skatteverket couldn't be reached, as when offline.
 * - `none`: Skatteverket was asked and has no table for the year or the one before, or the Salary fails in another way.
 *
 * With `leave`, the table is here, but only with the tax on a salary: what is
 * missing is the tax on the föräldrapenning of a full parental leave.
 */
export type TaxProblem = { kind: "place" } | { kind: "fetching"; leave?: true } | { kind: "unreachable"; leave?: true } | { kind: "none"; reason: string };

/** What the device knows of Skatteverket's data: its answers, and whether the last request failed. */
export interface TaxDevice {
  answers: TaxAnswers;
  failed: boolean;
}

export function taxProblem(salary: { kommun: string; forsamling: string; church: boolean }, error: string | null, missing: readonly TaxQuestion[], device: TaxDevice, ways: Ways = PEFI): TaxProblem | undefined {
  if (error === null) return undefined;
  if (salary.kommun === "" || salary.forsamling === "") return { kind: "place" };
  const waiting = waitingFor({ kommun: salary.kommun, forsamling: salary.forsamling, churchMember: salary.church }, missing, device.answers, ways);
  if (waiting.length === 0) return { kind: "none", reason: error };
  const leave = waiting.every((question) => "table" in question && question.column === 5);
  return { kind: device.failed ? "unreachable" : "fetching", ...(leave && { leave }) };
}

/**
 * Whether a Gross Salary that has its numbers may get others soon: a table
 * that it asked for isn't here yet, so it is taxed by the year before's until
 * it is, as pefigo does when Skatteverket can't be reached.
 */
export function provisional(salary: { kommun: string; forsamling: string; church: boolean }, error: string | null, missing: readonly TaxQuestion[], answers: TaxAnswers, ways: Ways = PEFI): boolean {
  return error === null && waitingFor({ kommun: salary.kommun, forsamling: salary.forsamling, churchMember: salary.church }, missing, answers, ways).length > 0;
}
