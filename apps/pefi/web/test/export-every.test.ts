// The file that the app saves, as a copy of everything: an economy made as the
// screens make one (export-made.ts), saved, and imported as Import.tsx does.
// Every field of every type comes back, but for the few that the file is
// documented not to hold, and the numbers worked out from the copy are those of
// the original.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Store } from "platform/sync/store.ts";
import { dayOf } from "../src/calc/day.ts";
import { billAccounts, budget, household, netWorth, ratesOf, salaries, startupShares, transferTemplates } from "../src/calc/plans/index.ts";
import { kinds, readBook, type Book, type Kind } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { exportFile } from "../src/model/export.ts";
import { balanceId, fileIdOf, importedId, madeOldId, prefixOf, rateId } from "../src/model/ids.ts";
import { plan, write, type Plan } from "../src/model/import.ts";
import { convert, tables } from "../src/model/pefigo.ts";
import { summarize } from "../src/model/summary.ts";
import { defaults } from "../src/schema.gen.ts";
import { ownerGiven } from "./calc-cases-owner.ts";
import { madeInApp, MADE_TODAY } from "./export-made.ts";
import { device, FakeServer } from "./fake.ts";
import { file, household as pefigoHousehold } from "./made.ts";

type AnyRow = { id: string; type: string } & Record<string, unknown>;

/** What a file is after it was saved and read again. */
const saved = (book: Book, at = Date.now()): unknown => JSON.parse(JSON.stringify(exportFile(book, at)));

/** What importing a file would do, as Import.tsx asks. */
const importing = (store: Store, economy: string, given: unknown): Plan => plan(store, convert(given, economy));

const rowsOf = (book: Book, kind: Kind): AnyRow[] => book[kind] as unknown as AnyRow[];

/** An economy that came from pefigo: the made-up household, with other names than what is made here has. */
function fromPefigo(store: Store): { economy: string; account: string; transfer: string } {
  const economy = createEconomy(store, "Vårt hem");
  const tables = pefigoHousehold();
  for (const rows of Object.values(tables)) for (const row of rows) if (typeof row["name"] === "string") row["name"] = `Old ${row["name"]}`;
  // Its yearly parameters are from 2024 (day 19723) and not from the first day of 2025, which the ones made here have
  // too. Of two from one day, the ids decide which counts, and between one from pefigo and one made here, the ids of a
  // copy may decide the other way (model/ids.ts): the one thing here that a copy would work out differently.
  for (const row of tables["swe_yearly_params"]!) row["valid_from"] = 19723;
  write(store, importing(store, economy, file(tables)));
  return { economy, account: importedId(economy, "acc-checking-01")!, transfer: importedId(economy, "transfer-rent-0123456789abcdef01")! };
}

/** The two economies that are copied: one that was only ever here, and one that went on here after it came from pefigo. */
const economies = ["made here", "made here on top of what came from pefigo"] as const;

/** The original, and a copy of it: its file imported into a new economy on a device that has nothing. */
async function both(which: (typeof economies)[number] = "made here") {
  const d = await device(new FakeServer());
  const made = madeInApp(d.store, which === "made here" ? undefined : fromPefigo(d.store));
  const book = readBook(d.store, made.id)!;
  const given = saved(book);
  const server = new FakeServer();
  const other = await device(server);
  const fresh = createEconomy(other.store, "Copy");
  const p = importing(other.store, fresh, given);
  write(other.store, p);
  return { d, made, book, given, server, other, fresh, p, copy: readBook(other.store, fresh)! };
}

/** The id that a thing of the original has in the copy. */
function idIn(book: Book, fresh: string): (kind: Kind | "economy", row: AnyRow) => string {
  const there = (id: string): string => importedId(fresh, fileIdOf(book.economy.id, id))!;
  return (kind, row) =>
    kind === "economy" ? fresh : kind === "balance" ? balanceId(there(row["account"] as string), row["date"] as string) : kind === "rate" ? rateId(fresh, row["currency"] as string) : there(row.id);
}

// What the file doesn't hold of a row, and what the copy has there instead. Everything else comes back as it was.
const notHeld: Partial<Record<Kind, Record<string, (copy: unknown, was: unknown) => boolean>>> = {
  // pefigo doesn't store when these two were made (`without` in `tables`).
  accountType: { createdAt: (copy) => copy === null },
  specialDate: { createdAt: (copy) => copy === null },
  // Made here, a transfer has no place among those of its moment. An imported one has: each made here is the only
  // one of its moment, and one that came from pefigo keeps the place it had.
  transfer: { order: (copy, was) => copy === (was ?? 0) },
};

test("the economy has every type of the schema, and a value in every field that a screen writes", async () => {
  const { book } = await both();
  for (const kind of kinds) {
    assert.ok(rowsOf(book, kind).length > 0, kind);
    for (const [field, empty] of Object.entries(defaults[kind])) {
      // Only an import writes these two.
      if (field === "importedAt" || (kind === "transfer" && field === "order")) continue;
      assert.ok(rowsOf(book, kind).some((row) => row[field] !== empty), `no ${kind} has a ${field}`);
    }
  }
  // Made here: every id is the store's random one, or follows from one.
  for (const kind of kinds) for (const row of rowsOf(book, kind)) assert.ok(kind === "balance" || kind === "rate" || madeOldId(row.id) !== undefined, `${kind} ${row.id}`);
  // Two share changes of one account on one day.
  assert.equal(book.shareChange.filter((c) => c.date === "2025-04-01").length, 2);
});

for (const which of economies) test(`a copy has every field of every thing as it was, and the import has nothing to say: ${which}`, async () => {
  const { book, copy, fresh, p, server, other } = await both(which);
  const old = which !== "made here";
  // Nothing under "What can't come over as it is", and the check after the import agrees: "Everything in the file is here".
  assert.deepEqual(p.converted.problems, []);
  assert.equal(p.kept, 0);
  assert.equal(summarize(copy, p.converted).agrees, true);
  // The server takes every edit, and another device has the same copy from it.
  await other.sync();
  assert.deepEqual(server.rejected, []);
  const second = await device(server);
  await second.sync();
  assert.equal(JSON.stringify(readBook(second.store, fresh)), JSON.stringify(copy));
  // Importing it twice is importing it once.
  assert.equal(importing(other.store, fresh, saved(book, p.converted.exportedAt)).ops.length, 0);
  const there = idIn(book, fresh);
  const ids = new Map<string, string>(kinds.flatMap((kind) => rowsOf(book, kind).map((row): [string, string] => [row.id, there(kind, row)])));
  let compared = 0;
  for (const kind of kinds) {
    const copies = new Map(rowsOf(copy, kind).map((row) => [row.id, row]));
    assert.equal(copies.size, rowsOf(book, kind).length, `how many of ${kind}`);
    assert.equal(p.kinds[kind].added, copies.size, `${kind} added`);
    for (const row of rowsOf(book, kind)) {
      const twin = copies.get(ids.get(row.id)!);
      assert.ok(twin, `${kind} ${String(row["name"] ?? row.id)} is in the copy`);
      for (const field of Object.keys(defaults[kind])) {
        const was: unknown = row[field];
        const is: unknown = twin[field];
        const where = `${kind}.${field} of ${String(row["name"] ?? row.id)}`;
        if (field === "importedAt") assert.equal(is, p.converted.exportedAt, where);
        else if (notHeld[kind]?.[field]) assert.ok(notHeld[kind][field](is, was), `${where}: ${JSON.stringify(is)}`);
        // What refers to another thing refers to that thing's copy.
        else assert.deepEqual(is, typeof was === "string" && ids.has(was) ? ids.get(was) : was, where);
        compared++;
      }
    }
  }
  // The ids of the copy are in the order of the original's, so what the order of two ids decides is decided the same.
  for (const kind of kinds) {
    if (kind === "balance" || kind === "rate") continue;
    // What came from pefigo is in the order of its own ids, and what was made here in that of its own. Between one of
    // each, the ids of the copy may decide the other way.
    for (const made of [true, false]) {
      const inOrder: string[] = rowsOf(book, kind).filter((row) => (madeOldId(row.id) !== undefined) === made).map((row) => ids.get(row.id)!);
      assert.deepEqual([...inOrder].sort(), inOrder, `the order of ${kind}`);
    }
  }
  // 78 things, each with every field of its type: 729 values. On top of the household's 30: a balance of an old account,
  // and a transfer and an End.
  assert.equal(ids.size, old ? 78 + 30 + 3 : 78);
  if (!old) assert.equal(compared, 729);
  // The economy's own: its settings come over. Its name and when it was made are its own.
  const [e, c] = [book.economy, copy.economy];
  assert.deepEqual([c.currency, c.forecastSamples, c.forecastInterval, c.forecastStartDays], [e.currency, e.forecastSamples, e.forecastInterval, e.forecastStartDays]);
  assert.deepEqual([e.currency, e.forecastSamples, e.forecastInterval, e.forecastStartDays], ["SEK", 500, "*-*-01", "*-*-25"]);
  assert.deepEqual([e.name, c.name, c.importedAt], ["Vårt hem", "Copy", p.converted.exportedAt]);
  if (old) {
    // What came from pefigo and what was made here refer to each other in the copy as they did.
    const [rent, savings] = [copy.transfer.find((t) => t.name === "Old Rent")!, copy.account.find((a) => a.name === "Savings")!];
    assert.deepEqual([rent.id, rent.to], [importedId(fresh, "transfer-rent-0123456789abcdef01"), savings.id]);
    assert.equal(copy.transfer.find((t) => t.name === "To the old account")!.to, importedId(fresh, "acc-checking-01"));
    assert.ok(copy.transferEnd.some((end) => end.transfer === rent.id && end.date === "2031-01-01"));
  }

  // What `tables` says pefigo has no column for is all there is to lose, and of it only these don't come back: an
  // account's startup fields are in startup_share_account, and the switch for Cashflows is beside the tables.
  const without = Object.values(tables).flatMap(({ type, without }) => Object.keys(without ?? {}).map((field) => `${type}.${field}`));
  assert.deepEqual(without.sort(), ["account.startup", "account.taxRate", "account.valuationDiscount", "accountType.createdAt", "specialDate.createdAt", "transfer.noCashflow", "transfer.order"]);
  assert.deepEqual(Object.entries(notHeld).flatMap(([kind, fields]) => Object.keys(fields).map((field) => `${kind}.${field}`)).sort(), ["accountType.createdAt", "specialDate.createdAt", "transfer.order"]);
  });

test("the tables of the file are ones that pefigo can hold: a number where it requires one", async () => {
  const { given } = await both();
  const file = given as { tables: Record<string, Record<string, unknown>[]>; pefi: { empty: Record<string, Record<string, string[]>> } };
  // What a screen left empty is 0 in its table, and named beside the tables.
  assert.deepEqual(Object.fromEntries(Object.entries(file.pefi.empty).map(([table, columns]) => [table, Object.fromEntries(Object.entries(columns).map(([column, ids]) => [column, ids.length]))])), {
    investment_round: { valuation: 2, pre_money_shares: 2, investment: 2 },
    share_change: { delta_shares: 1, total_price: 1 },
    startup_share_option: { shares: 1, strike_price_per_share: 1 },
    swe_yearly_params: { amount: 1, prisbasbelopp: 1, schablon_ranta: 1, isk_fribelopp: 1 },
  });
  for (const [table, columns] of Object.entries(file.pefi.empty)) {
    for (const [column, ids] of Object.entries(columns)) for (const id of ids) assert.equal(file.tables[table]!.find((row) => row["id"] === id)![column], 0, `${table}.${column}`);
  }
  // No number that pefigo requires is missing anywhere. When a row was made, pefigo's own rows may lack too.
  for (const [table, rows] of Object.entries(file.tables)) {
    for (const row of rows) for (const [column, value] of Object.entries(row)) if (typeof defaultOf(table, column) === "number") assert.equal(typeof value, "number", `${table}.${column}`);
  }
});

/** A value that every row of pefigo has in a column that is a required number: here, any number says so. */
function defaultOf(table: string, column: string): number | undefined {
  const c = tables[table]?.columns[column];
  return c?.is === "number" && !c.nullable && column !== "created_at" ? 0 : undefined;
}

test("its own file plans no edit in the economy, and an older one never undoes what was done since", async () => {
  const { d, made, book, given } = await both();
  const before = JSON.stringify(book);
  const p = importing(d.store, made.id, given);
  assert.equal(p.converted.own, true);
  assert.deepEqual(p.converted.problems, []);
  assert.deepEqual([p.ops.length, p.kept, p.settings], [0, 0, false]);
  assert.equal(JSON.stringify(readBook(d.store, made.id)), before);

  // After the file was saved: an amount is changed, a transfer is deleted, and another one is made.
  d.store.update(d.store.get("transfer", made.gift)!, { amount: "7500" });
  d.store.remove(d.store.get("transfer", made.empty)!);
  const later = d.store.create("transfer", made.id, { name: "Made later", from: null, to: null, amountType: "fixed", amount: "0", percent: 0, priority: 0, recurrence: "*-*-15", onceOffset: null, start: MADE_TODAY, startOffset: null, disabled: false, event: null, createdAt: Date.now() });
  const then = JSON.stringify(readBook(d.store, made.id));
  // The old file changes none of it: what is here is newer, and what isn't in the file isn't deleted for that.
  const old = importing(d.store, made.id, given);
  assert.equal(old.ops.length, 0);
  // The amount and the deleted transfer are the two that stay as they are although the file says otherwise.
  assert.equal(old.kept, 2);
  write(d.store, old);
  const now = readBook(d.store, made.id)!;
  assert.equal(JSON.stringify(now), then);
  assert.equal(now.transfer.find((t) => t.id === made.gift)!.amount, "7500");
  assert.equal(now.transfer.some((t) => t.id === made.empty), false);
  assert.equal(now.transfer.some((t) => t.id === later), true);
});

for (const which of economies) test(`the numbers worked out from a copy are those of the original: ${which}`, async () => {
  const { book, copy, p } = await both(which);
  assert.deepEqual(p.converted.problems, []);
  // Each in its own words for the ids: the same thing has the same word in both.
  const said = (of: Book): Record<string, string> => {
    const given = { ...ownerGiven(), today: dayOf(MADE_TODAY), rates: ratesOf(of) };
    const h = household(of, given);
    const own = of === book;
    const plain = (value: unknown): string => {
      let text = JSON.stringify(value, (_, v: unknown) => (v === undefined ? "undefined" : typeof v === "number" && !Number.isFinite(v) ? String(v) : v));
      // What came from pefigo, or from the file, by the id it has in a file. And what was made in the original, by the same.
      text = text.replaceAll(of.economy.id, "#economy").replaceAll(`${prefixOf(of.economy.id)}-`, "#");
      return own ? text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => `#${madeOldId(id)}`) : text;
    };
    const tried = (work: () => unknown): string => {
      try {
        return plain(work());
      } catch (err) {
        return `throws ${(err as Error).message}`;
      }
    };
    return {
      netWorth: tried(() => netWorth(h)),
      budget: tried(() => budget(h)),
      billAccounts: tried(() => billAccounts(h)),
      salaries: tried(() => salaries(h)),
      transferTemplates: tried(() => transferTemplates(h)),
      startupShares: tried(() => startupShares(h)),
    };
  };
  const [original, copied] = [said(book), said(copy)];
  for (const [name, text] of Object.entries(original)) {
    // Each has something to say, and it is no refusal.
    assert.ok(text.length > 20 && !text.startsWith("throws"), `${name}: ${text.slice(0, 200)}`);
    assert.equal(copied[name], text, name);
  }
  for (const name of ["budget", "billAccounts", "salaries", "transferTemplates", "startupShares"]) assert.ok(original[name]!.includes("#pefi-"), name);
  });
