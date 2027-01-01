// Skatteverket's answers on the device, with a made-up Skatteverket to ask.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { taxLookupFor, taxTableFor, type TaxHome } from "../src/calc/tax.ts";
import { taxDataFrom } from "../src/tax/answers.ts";
import { TaxTables } from "../src/tax/device.ts";
import { places } from "../src/tax/places.ts";

type Row = Record<string, string>;

const member: TaxHome = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING", churchMember: true };
const other: TaxHome = { ...member, churchMember: false };

/** Its rates, in 2026 only. A rate of 32.5 is table 32, as Skatteverket says: pefigo has 33 for it. */
let rates: Row[] = [];
const rates2026: Row[] = [
  { år: "2026", kommun: "EXEMPELKOMMUN", församling: "EXEMPELFÖRSAMLING", "summa, inkl. kyrkoavgift": "32.5", "summa, exkl. kyrkoavgift": "30.62", kyrkoavgift: "1.88" },
  { år: "2026", kommun: "EXEMPELKOMMUN", församling: "ANDRA FÖRSAMLINGEN", "summa, inkl. kyrkoavgift": "31.8", "summa, exkl. kyrkoavgift": "30.62", kyrkoavgift: "1.18" },
  { år: "2026", kommun: "ÄNGBY", församling: "ÄNGBY FÖRSAMLING", "summa, inkl. kyrkoavgift": "33.1", "summa, exkl. kyrkoavgift": "32.0", kyrkoavgift: "1.1" },
  { år: "2026", kommun: "ÅBY", församling: "ÅBY FÖRSAMLING", "summa, inkl. kyrkoavgift": "33.1", "summa, exkl. kyrkoavgift": "32.0", kyrkoavgift: "1.1" },
];
/** Its tables 31 and 32 of 2026, in which the tax is the table's number times a hundred, or its number as a percentage. They have no column 5. */
let tables: Row[] = [];
const tables2026: Row[] = [31, 32].flatMap((n) => [
  { år: "2026", tabellnr: `${n}`, "antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "2000", "kolumn 1": "0", "kolumn 2": "0" },
  { år: "2026", tabellnr: `${n}`, "antal dgr": "30B", "inkomst fr.o.m.": "2001", "inkomst t.o.m.": "80000", "kolumn 1": `${n * 100}`, "kolumn 2": "1" },
  { år: "2026", tabellnr: `${n}`, "antal dgr": "30%", "inkomst fr.o.m.": "80001", "inkomst t.o.m.": "", "kolumn 1": `${n}`, "kolumn 2": "2" },
]);

let offline = false;
/** What it was asked, without the paging. */
let asked: string[] = [];

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  const where = [...url.searchParams].filter(([name]) => !name.startsWith("_"));
  asked.push(where.map(([name, value]) => `${name}=${value}`).join(" "));
  if (offline) throw new TypeError("fetch failed");
  const results = (url.pathname.endsWith("/c67b320b-ffee-4876-b073-dd9236cd2a99") ? rates : tables).filter((row) => where.every(([name, value]) => row[name] === value));
  return Response.json({ resultCount: results.length, results });
};

const kept = new Map<string, string>();
globalThis.localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as Storage;

/** The middle of 2026, which tests move on from. */
let now = 0;
const clock = () => now;
const HOUR_MS = 3600_000;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  rates = rates2026;
  tables = tables2026;
  offline = false;
  asked = [];
  kept.clear();
  now = new Date(2026, 5, 15).getTime();
});

/** A page that has just opened. */
async function opened(): Promise<TaxTables> {
  const tax = new TaxTables(clock);
  await tax.opened;
  return tax;
}

test("a calculation gets what the device has, is told what's missing, and has it the next time", async () => {
  const tax = await opened();
  let told = 0;
  tax.subscribe(() => told++);

  // Nothing is here yet. The calculation doesn't wait: it fails as it would without tax data, and says what it lacked.
  let data = taxDataFrom(tax.answers());
  assert.throws(() => taxLookupFor(member, 2030, 2026, data), /no tax data for EXEMPELKOMMUN, EXEMPELFÖRSAMLING in 2026 or 2025: the tax rate of EXEMPELKOMMUN, EXEMPELFÖRSAMLING in 2026 isn't on this device yet/);
  assert.throws(() => taxLookupFor(member, 2026, 2026, data));
  assert.deepEqual(data.missing, [{ home: member, year: 2026 }, { home: member, year: 2025 }]);
  assert.deepEqual(asked, []);

  // What it lacked is fetched as pefigo asks for it, and the table with the rate.
  await tax.want(data.missing);
  assert.deepEqual(asked.toSorted(), [
    "kommun=EXEMPELKOMMUN församling=EXEMPELFÖRSAMLING år=2025",
    "kommun=EXEMPELKOMMUN församling=EXEMPELFÖRSAMLING år=2026",
    "tabellnr=32 år=2026 antal dgr=30%",
    "tabellnr=32 år=2026 antal dgr=30B",
  ]);
  assert.deepEqual([tax.version, told, tax.failed], [1, 1, false]);

  data = taxDataFrom(tax.answers());
  assert.equal(data.tableNumber(member, 2026), 32);
  assert.deepEqual(data.table(32, 2026), [
    { from: 1, to: 2000, percent: false, tax: 0 },
    { from: 2001, to: 80_000, percent: false, tax: 3200 },
    { from: 80_001, to: 0, percent: true, tax: 32 },
  ]);
  assert.equal(data.table(32, 2026), data.table(32, 2026));
  const tax2026 = taxLookupFor(member, 2030, 2026, data);
  assert.deepEqual([tax2026(1500), tax2026(40_000), tax2026(100_000)], [0, 3200, 32_000]);
  assert.deepEqual(data.missing, []);

  // The same home without the church fee has another table, and only that is fetched.
  asked = [];
  assert.equal(data.tableNumber(other, 2026), 31);
  assert.throws(() => data.table(31, 2026), /tax table 31 of 2026 isn't on this device yet/);
  assert.deepEqual(data.missing, [{ table: 31, year: 2026 }]);
  await tax.want(data.missing);
  assert.deepEqual(asked, ["tabellnr=31 år=2026 antal dgr=30B", "tabellnr=31 år=2026 antal dgr=30%"]);
  assert.equal(taxLookupFor(other, 2026, 2026, taxDataFrom(tax.answers()))(40_000), 3100);

  // Nothing is asked twice.
  asked = [];
  await tax.want([{ home: member, year: 2026 }, { home: other, year: 2026 }, { table: 31, year: 2026 }]);
  assert.deepEqual([asked, tax.version], [[], 2]);
});

test("who asks for what is on its way waits for it, and it's asked for once", async () => {
  const tax = await opened();
  let told = 0;
  tax.subscribe(() => told++);
  const question = { home: member, year: 2026 };
  const have = () => Object.keys(tax.answers().tables).length;
  const first = tax.want([question]);
  const second = tax.want([question]).then(have);
  assert.equal(await second, 1);
  await first;
  assert.deepEqual([asked.length, new Set(asked).size, told], [3, 3, 1]);
});

test("the answers are there for the next page, offline too, as plain data", async () => {
  const first = await opened();
  await first.want([{ home: member, year: 2026 }]);

  offline = true;
  asked = [];
  const tax = await opened();
  assert.equal(tax.version, 1);
  assert.deepEqual(tax.answers(), first.answers());
  // Only what a calculation reads of a table is kept: column 1 for a salary, and column 5 for föräldrapenning, which the made-up tables don't have.
  assert.deepEqual(tax.answers().tables["2026|32"]![1], { "antal dgr": "30B", "inkomst fr.o.m.": "2001", "inkomst t.o.m.": "80000", "kolumn 1": "3200", "kolumn 5": "" });
  // It can go to a Web Worker as it is.
  const there = taxDataFrom(structuredClone(tax.answers()));
  assert.equal(taxLookupFor(member, 2026, 2026, there)(40_000), 3200);
  assert.deepEqual([there.missing, asked], [[], []]);
});

test("what Skatteverket doesn't have is no tax data, and is asked for again after a day until the year is over", async () => {
  let tax = await opened();
  await tax.want([{ home: member, year: 2025 }, { table: 99, year: 2026 }, { table: 99, year: 2025 }]);
  const none = (data = taxDataFrom(tax.answers())) => {
    assert.throws(() => data.tableNumber(member, 2025), /^Error: no tax rate found for EXEMPELKOMMUN\/EXEMPELFÖRSAMLING\/2025$/);
    assert.deepEqual(data.table(99, 2025), []);
    return data;
  };
  let data = none();
  assert.deepEqual(data.table(99, 2026), []);
  assert.deepEqual(data.missing, []);

  now += 23 * HOUR_MS;
  tax = await opened();
  data = none();
  assert.deepEqual(data.table(99, 2026), []);
  assert.deepEqual(data.missing, []);

  // 2025 is over, so that stays. A table of 2026 may still come.
  now += 2 * HOUR_MS;
  tax = await opened();
  data = none();
  assert.throws(() => data.table(99, 2026), /isn't on this device yet/);
  assert.deepEqual(data.missing, [{ table: 99, year: 2026 }]);
});

test("offline, a calculation goes on without, and what it lacks is asked for again later", async () => {
  offline = true;
  const tax = await opened();
  let told = 0;
  tax.subscribe(() => told++);
  const missing = [{ home: member, year: 2026 }];
  await tax.want(missing);
  assert.deepEqual([asked.length, tax.failed, tax.version, told], [1, true, 0, 1]);
  assert.deepEqual(tax.answers(), { rates: {}, tables: {} });

  // Calculating again right away, as a screen does when told, asks nothing.
  await tax.want(missing);
  assert.deepEqual([asked.length, told], [1, 1]);
  now += 61_000;
  await tax.want(missing);
  assert.deepEqual([asked.length, told], [2, 1]);

  // Online again, it's told to try at once, and remembers what was wanted.
  offline = false;
  await tax.retry();
  assert.deepEqual([tax.failed, tax.version, told], [false, 1, 2]);
  assert.equal(taxLookupFor(member, 2026, 2026, taxDataFrom(tax.answers()))(40_000), 3200);
});

/** Puts a table on the device as it was kept before föräldrapenning was taxed: its rows with column 1 only. */
async function keepOld(number: number, year: number): Promise<void> {
  const first = await opened();
  await first.want([{ home: member, year }]);
  const opening = indexedDB.open("skatteverket", 1);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  const rows = first.answers().tables[`${year}|${number}`]!.map(({ "kolumn 5": _, ...old }) => old);
  const tx = db.transaction("tables", "readwrite");
  tx.objectStore("tables").put({ read: now, year, answer: rows }, `${year}|${number}`);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

test("a table kept with column 1 only still taxes a salary, and is read again when the tax on föräldrapenning is asked for", async () => {
  // Skatteverket has column 5: 400 more than column 1, or 3 percentage points more. The device kept its table before that was read.
  tables = tables2026.map((row) => ({ ...row, "kolumn 5": `${Number(row["kolumn 1"]) + (row["antal dgr"] === "30%" ? 3 : 400)}` }));
  await keepOld(32, 2026);
  offline = true;
  asked = [];
  const tax = await opened();
  assert.deepEqual(tax.answers().tables["2026|32"]![1], { "antal dgr": "30B", "inkomst fr.o.m.": "2001", "inkomst t.o.m.": "80000", "kolumn 1": "3200" });
  let data = taxDataFrom(tax.answers());
  let table = taxTableFor(member, 2026, 2026, data);
  // Offline, the salary is taxed as before, by what is kept.
  assert.equal(table.lookup(40_000), 3200);
  assert.deepEqual([data.missing, asked], [[], []]);
  // The föräldrapenning isn't taxed by nothing: its column is missing, and that is a question to Skatteverket.
  assert.throws(() => table.benefit(), /kolumn 5 of tax table 32 of 2026, which föräldrapenning is taxed by, isn't on this device yet/);
  assert.deepEqual(data.missing, [{ table: 32, year: 2026, column: 5 }]);
  await tax.want(data.missing);
  assert.deepEqual([asked, tax.failed, tax.version], [["tabellnr=32 år=2026 antal dgr=30B"], true, 1]);
  assert.equal(taxLookupFor(member, 2026, 2026, taxDataFrom(tax.answers()))(40_000), 3200);

  // Online again, the table is read once more, by itself, and has both columns.
  offline = false;
  asked = [];
  await tax.retry();
  assert.deepEqual([asked, tax.failed, tax.version], [["tabellnr=32 år=2026 antal dgr=30B", "tabellnr=32 år=2026 antal dgr=30%"], false, 2]);
  data = taxDataFrom(tax.answers());
  table = taxTableFor(member, 2026, 2026, data);
  // 40 000 is in the row of amounts: 3 200 in column 1, 3 600 in column 5. 100 000 is taxed by the percentage: 32 % and 35 %.
  assert.deepEqual([table.lookup(40_000), table.benefit()(40_000), table.lookup(100_000), table.benefit()(100_000)], [3200, 3600, 32_000, 35_000]);
  assert.deepEqual(data.missing, []);

  // It is kept that way, and not asked for again.
  asked = [];
  const next = await opened();
  assert.deepEqual(next.answers().tables["2026|32"]![1], { "antal dgr": "30B", "inkomst fr.o.m.": "2001", "inkomst t.o.m.": "80000", "kolumn 1": "3200", "kolumn 5": "3600" });
  await next.want([{ table: 32, year: 2026, column: 5 }, { table: 32, year: 2026 }]);
  assert.deepEqual(asked, []);
});

test("a table that Skatteverket gives without a column 5 isn't asked for over and over: the tax on föräldrapenning can't be read", async () => {
  // The made-up tables here have no column 5.
  const tax = await opened();
  await tax.want([{ home: member, year: 2026 }]);
  const data = taxDataFrom(tax.answers());
  const table = taxTableFor(member, 2026, 2026, data);
  assert.equal(table.lookup(40_000), 3200);
  assert.throws(() => table.benefit(), /parsing the tax in kolumn 5 of income 1 ""/);
  assert.deepEqual(data.missing, []);
});

test("the kommuner to choose from have their församlingar, and are kept", async () => {
  // They're those of the year that it really is.
  rates = rates2026.map((row) => ({ ...row, år: `${new Date().getFullYear()}` }));
  const all = await places();
  assert.deepEqual([...all], [
    ["EXEMPELKOMMUN", ["ANDRA FÖRSAMLINGEN", "EXEMPELFÖRSAMLING"]],
    ["ÄNGBY", ["ÄNGBY FÖRSAMLING"]],
    ["ÅBY", ["ÅBY FÖRSAMLING"]],
  ]);
  offline = true;
  assert.deepEqual(await places(), all);
});
