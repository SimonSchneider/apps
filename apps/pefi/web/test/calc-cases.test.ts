// Every recorded household: the whole of what pefigo answered, worked out
// again by pefi from the same stored data. Everything outside the forecasts
// must be the same to the last bit, and every forecast point within 1e-12 of
// its size, in both of the engine's modes.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Mode } from "../src/calc/engine/types.ts";
import { household } from "../src/calc/plans/index.ts";
import { type Compared, compare, failed, wordless } from "./calc-cases-compare.ts";
import { calculatorDay, forecast, parts, recorded } from "./calc-cases-expect.ts";
import { storedOf } from "../src/calc/plans/stored.ts";
import { rowOf } from "../src/model/book.ts";
import { bookOfExport, convert, toPefigo } from "../src/model/pefigo.ts";
import { type Case, ECONOMY, bookOf, caseFiles, casesOf, givenOf, pefiId, recordedCounts } from "./calc-cases-read.ts";
import { file, row } from "./made.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const MODES: Mode[] = ["redraw", "paths"];
const FORECAST_TOLERANCE = 1e-12;

interface Totals {
  cases: number;
  matching: number;
  parts: number;
  values: number;
  forecasts: number;
  points: Record<Mode, number>;
  differences: string[];
}

const noTotals = (): Totals => ({ cases: 0, matching: 0, parts: 0, values: 0, forecasts: 0, points: { redraw: 0, paths: 0 }, differences: [] });

/** One part: pefi must fail where pefigo did, and otherwise give the same. */
function part(name: string, want: any, work: () => any, into: Compared, within = 0): void {
  let got: any;
  try {
    got = recorded(work());
  } catch (err) {
    if (!failed(want)) into.differences.push(`${name}: pefi fails, pefigo doesn't: ${(err as Error).message}`);
    return;
  }
  if (failed(want)) into.differences.push(`${name}: pefigo fails, pefi doesn't: ${want.error}`);
  else compare(got, wordless(want), name, into, within);
}

/** Every part of what pefigo answered for a case, worked out and compared. Fails on a part it doesn't know. */
function differences(c: Case, totals: Totals): Compared {
  const book = bookOf(c);
  const h = household(book, givenOf(c, book));
  const found: Compared = { values: 0, differences: [] };
  // forecast_error is left out of expect when there is none, and compared all the same.
  const names = new Set([...Object.keys(c.expect), "forecast_error"]);
  for (const name of names) {
    const want = c.expect[name];
    if (name === "cashflows") {
      for (const by of Object.keys(want)) {
        const work = parts[`cashflows.${by}`];
        assert.ok(work, `${c.name}: no part cashflows.${by}`);
        part(`cashflows.${by}`, want[by], () => work(h, c), found);
        totals.parts++;
      }
    } else if (name === "transfer_calculator_days") {
      assert.equal(want.length, c.given.transfer_days?.length, `${c.name}: transfer_calculator_days`);
      for (const [i, wanted] of want.entries()) {
        part(`transfer_calculator_days[${i}]`, wanted, () => calculatorDay(h, c, i), found);
        totals.parts++;
      }
    } else if (name === "forecasts") {
      for (const which of Object.keys(want)) {
        const params = c.given.forecasts[which];
        assert.ok(params, `${c.name}: no given forecast ${which}`);
        for (const mode of MODES) {
          part(`forecasts.${which} (${mode})`, want[which], () => forecast(h, params, mode), found, FORECAST_TOLERANCE);
          if (!failed(want[which])) totals.points[mode] += want[which].accounts.reduce((n: number, a: any) => n + a.balances.length, 0);
        }
        totals.forecasts++;
        totals.parts++;
      }
    } else {
      const work = parts[name];
      assert.ok(work, `${c.name}: no part ${name}`);
      part(name, name === "forecast_error" && want !== undefined ? "an error" : want, () => work(h, c), found);
      totals.parts++;
    }
  }
  totals.values += found.values;
  return found;
}

// To look into a difference: CASE=<a case's name> runs that case alone, and DIFFS=<n> shows so many of its differences.
const SHOWN = Number(process.env["DIFFS"] ?? 5);

function check(c: Case, totals: Totals): void {
  const found = differences(c, totals).differences;
  totals.cases++;
  if (found.length === 0) totals.matching++;
  else totals.differences.push(...found.slice(0, SHOWN).map((d) => `${c.name}: ${d}`), ...(found.length > SHOWN ? [`${c.name}: … and ${found.length - SHOWN} more`] : []));
}

const counts = recordedCounts();
const only = process.env["CASE"];

for (const file of caseFiles()) {
  test(`pefi works out what pefigo answered for every household of ${file}`, (t) => {
    const totals = noTotals();
    for (const c of casesOf(file)) if (only === undefined || c.name === only) check(c, totals);
    t.diagnostic(`${file}: ${totals.matching} of ${totals.cases} cases match, ${totals.parts} parts, ${totals.values} values, ${totals.forecasts} forecasts, ${totals.points.redraw} points by redraw and ${totals.points.paths} by paths`);
    if (only === undefined) assert.equal(totals.cases, counts[file], `${file}: cases`);
    assert.deepEqual(totals.differences.slice(0, 60), [], `${totals.differences.length} lines of differences in ${totals.cases - totals.matching} cases`);
  });
}

test("Transfer Templates alike in everything pefigo sorts them by are listed as it stored them", () => {
  // pefigo's query ends at created_at, and SQLite then gives the rows as they are stored, which is how an export has them.
  const alike = { name: "Rent", created_at: 1767182499 };
  const stored = [row.transfer("transfer-rent-c"), row.transfer("transfer-rent-b", alike), row.transfer("transfer-rent-a", alike), row.transfer("transfer-rent-d", { ...alike, priority: 1 }), row.transfer("transfer-rent-0", alike)];
  const book = bookOfExport(convert(file({ transfer_template: stored }), ECONOMY));
  const listed = (b: typeof book) => storedOf(b).transfers.map((t) => t.id);
  assert.deepEqual(listed(book), ["transfer-rent-b", "transfer-rent-a", "transfer-rent-0", "transfer-rent-c", "transfer-rent-d"].map(pefiId));
  // What was made here has no place among them: it comes after them, by its ID.
  const made = ["made-here-2", "0-made-here-1"].map((id) => rowOf("transfer", id, ECONOMY, { name: "Rent", recurrence: "*-*-01", priority: 0, start: "2026-01-01", createdAt: 1767182499 }));
  const both = { ...book, transfer: [...book.transfer, ...made].sort((a, b) => (a.id < b.id ? -1 : 1)) };
  const tied = [pefiId("transfer-rent-b"), pefiId("transfer-rent-a"), pefiId("transfer-rent-0"), "0-made-here-1", "made-here-2"];
  assert.deepEqual(listed(both).slice(0, 5), tied);
  // An export of pefi has them in that order too, so that pefigo lists them the same.
  const back = toPefigo(both).tables["transfer_template"]!.map((r) => (String(r["id"]).includes("made") ? String(r["id"]) : pefiId(String(r["id"]))));
  assert.deepEqual(back.filter((id) => tied.includes(id)), tied);
  assert.deepEqual(listed(bookOfExport(convert(toPefigo(book), ECONOMY))), listed(book));
});
