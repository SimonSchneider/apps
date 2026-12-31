// What to say of the Tax Table a Gross Salary is taxed by, and while the
// device doesn't have it. The tables are Skatteverket's, fetched when a
// calculation first asks for one and kept on the device (tax/device.ts).
import type { Household } from "../../../calc/plans/index.ts";
import { type TaxedBy, type TaxHome, taxTableNumber } from "../../../calc/tax.ts";
import { type TaxAnswers, type TaxQuestion, rateKey } from "../../../tax/answers.ts";

/** "table 31 of 2025", and why it is that one where it isn't the segment's own year's. */
export function taxedBySaid(by: TaxedBy): string {
  const table = `Table ${by.table} of ${by.year}, column 1`;
  if (by.insteadOf !== undefined) return `${table}. Skatteverket has none for ${by.insteadOf} yet.`;
  return by.later ? `${table}: this year’s, until the later ones are out.` : table;
}

/** What a Household's calculations asked of Skatteverket's data that the device didn't have. Ask after they have run. */
export function missingTax(h: Household): readonly TaxQuestion[] {
  const tax = h.given.tax as { missing?: readonly TaxQuestion[] };
  return tax.missing ?? [];
}

/** The questions among them that are about the tax of one home: its tax rate, or the table that goes with it. */
export function waitingFor(home: TaxHome, missing: readonly TaxQuestion[], answers: TaxAnswers): TaxQuestion[] {
  return missing.filter((question) => {
    if ("home" in question) return question.home.kommun === home.kommun && question.home.forsamling === home.forsamling && question.home.churchMember === home.churchMember;
    try {
      return taxTableNumber(answers.rates[rateKey(home, question.year)] ?? undefined, home.churchMember) === question.table;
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
 */
export type TaxProblem = { kind: "place" } | { kind: "fetching" } | { kind: "unreachable" } | { kind: "none"; reason: string };

/** What the device knows of Skatteverket's data: its answers, and whether the last request failed. */
export interface TaxDevice {
  answers: TaxAnswers;
  failed: boolean;
}

export function taxProblem(salary: { kommun: string; forsamling: string; church: boolean }, error: string | null, missing: readonly TaxQuestion[], device: TaxDevice): TaxProblem | undefined {
  if (error === null) return undefined;
  if (salary.kommun === "" || salary.forsamling === "") return { kind: "place" };
  const waiting = waitingFor({ kommun: salary.kommun, forsamling: salary.forsamling, churchMember: salary.church }, missing, device.answers);
  if (waiting.length === 0) return { kind: "none", reason: error };
  return { kind: device.failed ? "unreachable" : "fetching" };
}

/**
 * Whether a Gross Salary that has its numbers may get others soon: a table
 * that it asked for isn't here yet, so it is taxed by the year before's until
 * it is, as pefigo does when Skatteverket can't be reached.
 */
export function provisional(salary: { kommun: string; forsamling: string; church: boolean }, error: string | null, missing: readonly TaxQuestion[], answers: TaxAnswers): boolean {
  return error === null && waitingFor({ kommun: salary.kommun, forsamling: salary.forsamling, churchMember: salary.church }, missing, answers).length > 0;
}
