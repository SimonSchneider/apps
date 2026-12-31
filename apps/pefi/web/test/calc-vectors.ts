// What the tests of the calculations share: reading a file of pefigo's
// recorded vectors, running every one, and failing when one was left out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Breakdown } from "../src/calc/salary.ts";
import type { TaxRow } from "../src/calc/tax.ts";

const REFERENCE = new URL("../../testdata/reference/", import.meta.url);

export function reference(path: string): unknown {
  return JSON.parse(readFileSync(new URL(path, REFERENCE), "utf8"));
}

/** A number of a vector. JSON has none for these three, so the recorder wrote them as texts. */
export function num(value: unknown): number {
  if (value === "NaN") return NaN;
  if (value === "Infinity") return Infinity;
  if (value === "-Infinity") return -Infinity;
  assert.equal(typeof value, "number", `${JSON.stringify(value)} is not a number`);
  return value as number;
}

/** The same number, bit for bit: -0 is not 0, and NaN is NaN. */
export function same(actual: number, expected: unknown, what = "result"): void {
  const want = num(expected);
  assert.ok(Object.is(actual, want), `${what}: got ${fmt(actual)}, want ${fmt(want)}`);
}

function fmt(n: number): string {
  return Object.is(n, -0) ? "-0" : String(n);
}

/**
 * A vector as an object with exactly these keys: the ones in `required`, and
 * any of `optional`. A key the test doesn't know fails, so that a new kind of
 * vector can't pass unread.
 */
export function keys<T extends object>(vector: unknown, required: readonly string[], optional: readonly string[] = []): T {
  assert.ok(vector !== null && typeof vector === "object" && !Array.isArray(vector), "not an object");
  const have = Object.keys(vector);
  for (const key of required) assert.ok(have.includes(key), `no ${key}`);
  for (const key of have) assert.ok(required.includes(key) || optional.includes(key), `${key} is not known to the test`);
  return vector as T;
}

/** A vector as a list of exactly that many numbers. */
export function numbers(vector: unknown, length: number): number[] {
  assert.ok(Array.isArray(vector) && vector.length === length, `not a list of ${length}`);
  return vector.map(num);
}

/**
 * A vector that has either an answer or an error, never both: runs `check`
 * when it has the answer, and otherwise requires `run` to throw. That it
 * fails is what matters. The words are pefi's own.
 */
export function answerOrError<R>(vector: { error?: string }, answers: readonly string[], run: () => R, check: (result: R) => void): void {
  const answered = answers.some((key) => key in vector);
  assert.notEqual(answered, vector.error !== undefined, "an answer or an error, not both or neither");
  if (vector.error !== undefined) assert.throws(run, Error, `pefigo fails with: ${vector.error}`);
  else check(run());
}

/**
 * The tests of one vector file. Every section gets a test of its own with
 * `section`, and `done` adds the test that every section and every vector of
 * the file was run, by the counts in the reference's summary.json.
 */
export function vectors(name: string) {
  const file = reference(`vectors/${name}.json`) as Record<string, { about: string; vectors: unknown[] } | string>;
  const ran = new Map<string, number>();
  return {
    section(section: string, check: (vector: unknown) => void): void {
      test(`${name}.json ${section}`, (t) => {
        const found = file[section];
        assert.ok(found !== undefined && typeof found !== "string", `${name}.json has no section ${section}`);
        let count = 0;
        for (const [i, vector] of found.vectors.entries()) {
          try {
            check(vector);
          } catch (err) {
            throw new Error(`${name}.json ${section}[${i}] ${JSON.stringify(vector).slice(0, 400)}: ${err instanceof Error ? err.message : err}`, { cause: err });
          }
          count++;
        }
        ran.set(section, count);
        t.diagnostic(`${name}.json ${section}: ${count} vectors`);
      });
    },
    done(): void {
      test(`every vector of ${name}.json was run`, (t) => {
        const summary = reference("summary.json") as { vectors: Record<string, Record<string, number>> };
        const recorded = summary.vectors[`vectors/${name}.json`];
        assert.ok(recorded, `summary.json doesn't know ${name}.json`);
        assert.deepEqual(Object.keys(file).filter((key) => key !== "about").sort(), Object.keys(recorded).sort(), "the sections of the file");
        assert.deepEqual(Object.fromEntries(ran), recorded, "the vectors run in each section");
        t.diagnostic(`${name}.json: ${[...ran.values()].reduce((a, b) => a + b, 0)} vectors`);
      });
    },
  };
}

/** A salary breakdown as the vectors write one. */
export function sameBreakdown(actual: Breakdown, expected: unknown): void {
  const want = keys<Record<string, unknown>>(expected, [
    "gross_monthly",
    "vacation_supplement",
    "sick_pay_deduction",
    "vab_deduction",
    "partial_parental_deduction",
    "adjusted_gross",
    "tax",
    "net_monthly",
    "is_full_parental_leave",
    "fk_sjuk_compensation",
  ]);
  same(actual.grossMonthly, want["gross_monthly"], "gross_monthly");
  same(actual.vacationSupplement, want["vacation_supplement"], "vacation_supplement");
  same(actual.sickPayDeduction, want["sick_pay_deduction"], "sick_pay_deduction");
  same(actual.vabDeduction, want["vab_deduction"], "vab_deduction");
  same(actual.partialParentalDeduction, want["partial_parental_deduction"], "partial_parental_deduction");
  same(actual.adjustedGross, want["adjusted_gross"], "adjusted_gross");
  same(actual.tax, want["tax"], "tax");
  same(actual.netMonthly, want["net_monthly"], "net_monthly");
  assert.equal(actual.isFullParentalLeave, want["is_full_parental_leave"], "is_full_parental_leave");
  same(actual.fkSjukCompensation, want["fk_sjuk_compensation"], "fk_sjuk_compensation");
}

/** The rows of the real Tax Table 31 of 2025, which the reference keeps as [from, to, percent, tax]. */
export function table31(): TaxRow[] {
  const table = reference("refdata/tax_table_31_2025.json") as { rows: unknown[] };
  return table.rows.map(taxRow);
}

export function taxRow(row: unknown): TaxRow {
  const [from, to, percent, tax] = numbers(row, 4) as [number, number, number, number];
  assert.ok(percent === 0 || percent === 1, "percent is 0 or 1");
  return { from, to, percent: percent === 1, tax };
}
