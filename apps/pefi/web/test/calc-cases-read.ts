// Reads the recorded households of testdata/reference/cases: what pefigo had
// stored, what it was given, and what it answered. The reference's README.md
// says what is in a case.
import { readdirSync, readFileSync } from "node:fs";
import { type Day, dayOf } from "../src/calc/day.ts";
import { type Given, defaultCurrency } from "../src/calc/plans/given.ts";
import { PEFIGO } from "../src/calc/ways.ts";
import type { TaxData, TaxHome, TaxRow } from "../src/calc/tax.ts";
import type { Book } from "../src/model/book.ts";
import { prefixOf } from "../src/model/ids.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";

export const ECONOMY = "00000000-0000-4000-8000-000000000001";
const PREFIX = `${prefixOf(ECONOMY)}-`;
const reference = new URL("../../testdata/reference/", import.meta.url);

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RecordedForecast {
  duration_days: number;
  interval: string;
  samples: number;
  group_by: string;
  placements?: Record<string, { date?: string; left_out?: boolean }>;
}

export interface Case {
  file: string;
  name: string;
  today: string;
  uncertain?: boolean;
  export: unknown;
  given: {
    tax: {
      table_numbers: { kommun: string; forsamling: string; year: string; church_member: boolean; number?: number; error?: string }[];
      tables: { number: number; year: string; rows?: [number, number, number, number][]; ref?: string; error?: string }[];
    };
    rates: { from: string; to: string; rate?: number; error?: string }[];
    forecasts: Record<string, RecordedForecast>;
    transfer_amounts?: Record<string, number>;
    transfer_days?: { day: string; amounts: Record<string, number> }[];
  };
  expect: Record<string, any>;
}

/** The files of cases, in order. */
export function caseFiles(): string[] {
  return readdirSync(new URL("cases/", reference))
    .filter((name) => name.endsWith(".jsonl"))
    .sort();
}

export function* casesOf(file: string): Generator<Case> {
  for (const line of readFileSync(new URL(`cases/${file}`, reference), "utf8").split("\n")) if (line !== "") yield { ...JSON.parse(line), file } as Case;
}

export function* cases(): Generator<Case> {
  for (const file of caseFiles()) yield* casesOf(file);
}

/** How many cases the last recording put in each file. */
export function recordedCounts(): Record<string, number> {
  const summary = JSON.parse(readFileSync(new URL("summary.json", reference), "utf8"));
  const counts: Record<string, number> = {};
  for (const [file, count] of Object.entries(summary.cases)) counts[file.replace(/^cases\//, "")] = (count as { cases: number }).cases;
  return counts;
}

/** The Book that importing the case's export gives. */
export function bookOf(c: Case): Book {
  return bookOfExport(convert(c.export, ECONOMY));
}

const shared = new Map<string, TaxRow[]>();

function rowsOf(table: Case["given"]["tax"]["tables"][number]): TaxRow[] {
  const read = (rows: [number, number, number, number][]) => rows.map(([from, to, percent, tax]) => ({ from, to, percent: percent !== 0, tax }));
  if (table.rows !== undefined) return read(table.rows);
  // A table that Skatteverket has no rows of is written without any.
  if (table.ref === undefined) return [];
  let rows = shared.get(table.ref!);
  if (rows === undefined) shared.set(table.ref!, (rows = read(JSON.parse(readFileSync(new URL(table.ref!, reference), "utf8")).rows)));
  return rows;
}

/** Skatteverket as it answered pefigo when the case was recorded. What pefigo never asked has no answer. */
function taxOf(c: Case): TaxData {
  const { table_numbers: numbers, tables } = c.given.tax;
  return {
    tableNumber(home: TaxHome, year: number): number {
      const answer = numbers.find((n) => n.kommun === home.kommun && n.forsamling === home.forsamling && n.year === String(year) && n.church_member === home.churchMember);
      if (answer === undefined) throw new Error(`the case was not given the tax table number of ${home.kommun}/${home.forsamling}/${year}`);
      if (answer.number === undefined) throw new Error(answer.error);
      return answer.number;
    },
    table(number: number, year: number): readonly TaxRow[] {
      const answer = tables.find((t) => t.number === number && t.year === String(year));
      if (answer === undefined) throw new Error(`the case was not given tax table ${number} of ${year}`);
      if (answer.error !== undefined) throw new Error(answer.error);
      return rowsOf(answer);
    },
  };
}

/** What the case's numbers were worked out from that isn't in its export. */
export function givenOf(c: Case, book: Book): Given {
  const currency = defaultCurrency(book);
  const rates: Record<string, number> = {};
  for (const r of c.given.rates) if (r.to === currency && r.rate !== undefined) rates[r.from] = r.rate;
  // The reference is pefigo's answers, so it is asked pefigo's way.
  return { today: dayOf(c.today), tax: taxOf(c), rates, ways: PEFIGO };
}

export const day = (date: string): Day => dayOf(date);

/** The ID here of what has an ID in pefigo. */
export const pefiId = (oldId: string): string => PREFIX + oldId;

/** The ID here of a Transfer Template of pefigo's: a stored one's own, or one made from a Salary or a Bill. */
export function pefiTemplateId(oldId: string): string {
  const made = /^(salary|salary-pension|bill):(.*)$/.exec(oldId);
  return made ? `${made[1]}:${PREFIX}${made[2]}` : PREFIX + oldId;
}

/** A result with every ID as pefigo has it: in texts and in the names of fields. */
export function withOldIds<T>(value: T): T {
  if (typeof value === "string") return value.replaceAll(PREFIX, "") as T;
  if (Array.isArray(value)) return value.map(withOldIds) as T;
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) => [key.replaceAll(PREFIX, ""), withOldIds(v)])) as T;
  return value;
}
