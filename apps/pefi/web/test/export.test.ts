// The file that the app saves of an economy, against the real store: what it
// holds, and what importing it does, elsewhere and where it came from.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Store } from "platform/sync/store.ts";
import { readBook, type Book } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { exportFile, fileName, notesOn } from "../src/model/export.ts";
import { balanceId, importedId, madeIdOf, madeOldId, prefixOf, rateId, VALID_ID } from "../src/model/ids.ts";
import { plan, write, type Plan } from "../src/model/import.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { summarize } from "../src/model/summary.ts";
import { device, FakeServer } from "./fake.ts";
import { file, household, row, type Tables } from "./made.ts";

const LATER = "2026-01-02T12:00:00Z";

/** What a file is after it was saved and read again. */
const saved = (book: Book, at = Date.now()): unknown => JSON.parse(JSON.stringify(exportFile(book, at)));

const importing = (store: Store, economy: string, given: unknown): Plan => plan(store, convert(given, economy));

const touched = (p: Plan): number => Object.values(p.kinds).reduce((sum, c) => sum + c.added + c.changed + c.removed, 0);

function withMealCard(): Tables {
  const tables = household();
  tables["transfer_template"]!.push(row.transfer("transfer-card-0123456789abcdef01", { name: "Matkort" }));
  return tables;
}

/** An economy that came from pefigo and went on here: an account with a balance, a transfer from it, a rate, and two switches. */
async function economy() {
  const d = await device(new FakeServer());
  const id = createEconomy(d.store, "Home");
  write(d.store, importing(d.store, id, file(withMealCard())));
  const account = d.store.create("account", id, { name: "Travel", createdAt: 5 });
  d.store.put("balance", balanceId(account, "2026-03-01"), id, { account, date: "2026-03-01", amount: "1200" });
  const checking = importedId(id, "acc-checking-01")!;
  const transfer = d.store.create("transfer", id, { name: "To travel", from: checking, to: account, amountType: "fixed", amount: "500", percent: 0, priority: 0, recurrence: "*-*-25", start: "2026-03-01", noCashflow: true, createdAt: 6 });
  d.store.put("rate", rateId(id, "EUR"), id, { currency: "EUR", rate: 11.5, date: "" });
  // The meal card came with the switch on, by its name. Here it was turned off.
  const card = readBook(d.store, id)!.transfer.find((t) => t.name === "Matkort")!;
  assert.equal(card.noCashflow, true);
  d.store.update(card, { noCashflow: false });
  return { d, id, account, transfer };
}

test("what was made here has a name in a file, which only says so", () => {
  // Its 128 bits, six to a character, in the characters' own order: "-" is 0, "1" is 2 and "F" is 16. The 4 of the
  // 13th digit is bit 49, so the 9th character is 010000. The 8 of the 17th is bit 64, so the 11th is 000010. And the
  // last 1 is bit 127, with four bits to spare after it: 010000.
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(madeOldId(id), "pefi---------F-1----------F");
  assert.equal(madeIdOf("pefi---------F-1----------F"), id);
  // One id has one name: G ends in bits that no id has.
  assert.equal(madeIdOf("pefi---------F-1----------G"), undefined);
  // They sort as the ids do, whatever the ids are.
  const some = ["00000000-0000-4000-8000-000000000001", "0fffffff-ffff-4fff-bfff-ffffffffffff", "10000000-0000-4000-8000-000000000000", "9abcdef0-1234-4567-89ab-cdef01234567", "a0000000-0000-4000-8000-000000000000", "ffffffff-ffff-4fff-bfff-fffffffffffe", "ffffffff-ffff-4fff-bfff-ffffffffffff"];
  assert.deepEqual([...some].sort(), some);
  assert.deepEqual(some.map((one) => madeOldId(one)!).sort(), some.map((one) => madeOldId(one)!));
  for (const one of some) assert.equal(madeIdOf(madeOldId(one)!), one);
  assert.equal(madeIdOf("acc-checking-01"), undefined);
  assert.equal(madeIdOf("pefi-short"), undefined);
  // What pefigo made, and what a test made, isn't called that.
  assert.equal(madeOldId("acc-checking-01"), undefined);
  // In another economy it is imported like anything else, and its balance has room for an id.
  const other = "11111111-1111-4111-8111-111111111111";
  const there = importedId(other, "pefi---------F-1----------F")!;
  assert.equal(there, `${prefixOf(other)}-pefi---------F-1----------F`);
  assert.ok(VALID_ID.test(balanceId(there, "2026-03-01")));
});

test("the file is an export of pefigo with pefi's own things beside it", async () => {
  const { d, id, account, transfer } = await economy();
  const book = readBook(d.store, id)!;
  const made = exportFile(book, Date.parse("2026-12-31T10:20:30.789Z"));
  // To the second, in UTC, as pefigo writes it.
  assert.equal(made.exported_at, "2026-12-31T10:20:30Z");
  const accounts = made.tables["account"]!;
  assert.deepEqual(accounts.map((a) => a["name"]).sort(), ["Checking", "Mortgage", "Savings", "Shares", "Travel"]);
  const travel = accounts.find((a) => a["name"] === "Travel")!;
  assert.equal(travel["id"], madeOldId(account));
  const moved = made.tables["transfer_template"]!.find((t) => t["name"] === "To travel")!;
  assert.deepEqual([moved["id"], moved["from_account_id"], moved["to_account_id"]], [madeOldId(transfer), "acc-checking-01", madeOldId(account)]);
  assert.deepEqual(made.tables["account_snapshot"]!.filter((b) => b["account_id"] === madeOldId(account)), [{ account_id: madeOldId(account), date: 20513, balance: "fixed(1200)" }]);
  // What pefigo has no place for.
  assert.deepEqual(made.pefi, { economy: id, rates: [{ currency: "EUR", rate: 11.5, date: "" }], left_out_of_cashflows: [madeOldId(transfer)], empty: {} });
  // No row has a column that pefigo doesn't have.
  for (const t of made.tables["transfer_template"]!) assert.equal("noCashflow" in t || "no_cashflow" in t, false);
});

test("the file imports into another economy as the same things, and exports the same again", async () => {
  const { d, id, account, transfer } = await economy();
  const given = saved(readBook(d.store, id)!);

  const other = await device(new FakeServer());
  const fresh = createEconomy(other.store, "Copy");
  const p = importing(other.store, fresh, given);
  assert.deepEqual(p.converted.problems, []);
  assert.equal(p.converted.own, false);
  assert.equal(p.kinds.rate.added, 1);
  write(other.store, p);
  const book = readBook(other.store, fresh)!;
  assert.equal(summarize(book, p.converted).agrees, true);

  // Everything is there, under ids of this economy.
  const travel = book.account.find((a) => a.name === "Travel")!;
  assert.equal(travel.id, `${prefixOf(fresh)}-${madeOldId(account)}`);
  assert.deepEqual(book.balance.filter((b) => b.account === travel.id).map((b) => [b.date, b.amount]), [["2026-03-01", "1200"]]);
  const moved = book.transfer.find((t) => t.name === "To travel")!;
  assert.equal(moved.id, `${prefixOf(fresh)}-${madeOldId(transfer)}`);
  assert.deepEqual([moved.from, moved.to, moved.amount, moved.recurrence], [importedId(fresh, "acc-checking-01"), travel.id, "500", "*-*-25"]);
  assert.deepEqual(book.rate.map((r) => [r.id, r.currency, r.rate, r.date]), [[rateId(fresh, "EUR"), "EUR", 11.5, ""]]);
  // The switches are as they were, and not as the names say.
  assert.equal(moved.noCashflow, true);
  assert.equal(book.transfer.find((t) => t.name === "Matkort")!.noCashflow, false);
  assert.equal(book.transfer.filter((t) => t.noCashflow).length, 1);

  // The same file again, but for which economy wrote it. The rows of a table are in the order of the ids here, which says nothing.
  type Saved = { schema_version: string; tables: Record<string, Record<string, unknown>[]>; pefi: { economy: string; rates: unknown[]; left_out_of_cashflows: string[] } };
  const again = saved(book) as Saved;
  const first = given as Saved;
  assert.equal(again.pefi.economy, fresh);
  const rows = (f: Saved) => Object.fromEntries(Object.entries(f.tables).map(([name, table]) => [name, table.map((r) => JSON.stringify(r)).sort()]));
  assert.deepEqual(rows(again), rows(first));
  // The household's 33 rows, the meal card, and the account, its balance and the transfer that were made here.
  assert.equal(Object.values(first.tables).reduce((sum, table) => sum + table.length, 0), 37);
  assert.deepEqual([again.schema_version, again.pefi.rates, again.pefi.left_out_of_cashflows], [first.schema_version, first.pefi.rates, first.pefi.left_out_of_cashflows]);
  // The transfers are in the order pefigo lists them in, which their table has.
  assert.deepEqual(again.tables["transfer_template"]!.map((t) => t["id"]), first.tables["transfer_template"]!.map((t) => t["id"]));
  // Twice is once.
  assert.equal(importing(other.store, fresh, given).ops.length, 0);
});

test("the last day of the month, which pefigo's patterns don't have, comes through pefi's own file without a note", async () => {
  const { d, id, transfer } = await economy();
  // Chosen in the picker: the transfer, an account's payout and the days a forecast reports.
  d.store.update(readBook(d.store, id)!.transfer.find((t) => t.id === transfer)!, { recurrence: "*-*-last" });
  d.store.update(readBook(d.store, id)!.account.find((a) => a.name === "Travel")!, { payoutPattern: "*-*/3-last" });
  d.store.update(readBook(d.store, id)!.economy, { forecastInterval: "*-12-last" });
  const given = saved(readBook(d.store, id)!) as { tables: Record<string, Record<string, unknown>[]> };
  // The file has it as it is stored. pefigo itself would refuse such a pattern.
  assert.deepEqual(given.tables["transfer_template"]!.filter((t) => t["name"] === "To travel").map((t) => t["recurrence"]), ["*-*-last"]);

  const other = await device(new FakeServer());
  const fresh = createEconomy(other.store, "Copy");
  const p = importing(other.store, fresh, given);
  assert.deepEqual(p.converted.problems, []);
  write(other.store, p);
  const book = readBook(other.store, fresh)!;
  assert.equal(book.transfer.find((t) => t.name === "To travel")!.recurrence, "*-*-last");
  assert.equal(book.account.find((a) => a.name === "Travel")!.payoutPattern, "*-*/3-last");
  assert.equal(book.economy.forecastInterval, "*-12-last");
  // What isn't a pattern to pefi either is still said, and kept.
  const wrong = structuredClone(given);
  wrong.tables["transfer_template"]!.find((t) => t["name"] === "To travel")!["recurrence"] = "*-last-01";
  const again = await device(new FakeServer());
  const noted = importing(again.store, createEconomy(again.store, "Copy"), wrong).converted.problems;
  assert.deepEqual(noted.map((n) => [n.where, n.what]), [["transfer_template.recurrence", "isn’t a date pattern. It is kept as it is"]]);
});

test("an economy's own file changes nothing in it, marks nothing as pefigo's, and deletes nothing", async () => {
  const { d, id, account, transfer } = await economy();
  const before = JSON.stringify(readBook(d.store, id));
  const given = saved(readBook(d.store, id)!);
  const p = importing(d.store, id, given);
  assert.equal(p.converted.own, true);
  assert.deepEqual(p.converted.problems, []);
  // What was made here is itself, not a second one.
  assert.ok(p.converted.entities.some((e) => e.id === account && e.type === "account"));
  assert.ok(p.converted.entities.some((e) => e.id === transfer && e.fields["to"] === account));
  assert.deepEqual([p.ops.length, touched(p), p.kept, p.settings], [0, 0, 0, false]);
  // And the check after an import holds the file against all of the economy.
  assert.equal(summarize(readBook(d.store, id)!, p.converted).agrees, true);

  // What came from a later export of pefigo, and isn't in the file, stays. So does what changed here since, and what was deleted.
  const more = withMealCard();
  more["account"]!.push(row.account("acc-new-0000001", { name: "New in pefigo" }));
  write(d.store, importing(d.store, id, file(more, LATER)));
  const book = readBook(d.store, id)!;
  d.store.update(book.account.find((a) => a.id === account)!, { name: "Trips" });
  d.store.remove(book.transfer.find((t) => t.id === transfer)!);
  const then = JSON.stringify(readBook(d.store, id));
  assert.notEqual(then, before);
  const second = importing(d.store, id, given);
  assert.deepEqual([second.ops.length, touched(second)], [0, 0]);
  // The name, and the transfer, which stays deleted.
  assert.equal(second.kept, 2);
  const after = readBook(d.store, id)!;
  assert.ok(after.account.some((a) => a.name === "New in pefigo"));
  assert.equal(after.account.find((a) => a.id === account)!.importedAt, null);
  assert.equal(after.balance.find((b) => b.account === account)!.importedAt, null);
});

test("a rate that can't be read is left out, and said", () => {
  const given = { ...file(household()), pefi: { economy: "another", rates: [{ currency: "EUR", rate: 11.5, date: "2026-12-30" }, { currency: "euro", rate: 11.5, date: "" }, { currency: "USD", rate: 0, date: "" }, "USD"], left_out_of_cashflows: ["transfer-rent-0123456789abcdef01", 7] } };
  const c = convert(given, "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(c.problems, [{ where: "pefi.rates", what: "has a value that can’t be read", rows: 3 }]);
  const book = bookOfExport(c);
  assert.deepEqual(book.rate.map((r) => [r.currency, r.rate, r.date]), [["EUR", 11.5, "2026-12-30"]]);
  assert.deepEqual(book.transfer.filter((t) => t.noCashflow).map((t) => t.name), ["Rent"]);
});

test("the file is named with the economy and the day", () => {
  // Only a to z and digits: å is a, and a letter that has none of them in it is left out.
  assert.equal(fileName("Vårt hem & Co.", "2026-12-31"), "pefi-vart-hem-co-2026-12-31.json");
  assert.equal(fileName("Økonomi 2", "2026-12-31"), "pefi-konomi-2-2026-12-31.json");
  assert.equal(fileName("家計", "2026-12-31"), "pefi-economy-2026-12-31.json");
  assert.equal(fileName("  ", "2026-12-31"), "pefi-economy-2026-12-31.json");
  assert.equal(fileName("../../etc", "2026-12-31"), "pefi-etc-2026-12-31.json");
  // 40 characters of a long name, and no dash at the end: 13 × "abc " is cut after the tenth word.
  assert.equal(fileName("abc ".repeat(13), "2026-01-02"), `pefi-${"abc-".repeat(10).slice(0, -1)}-2026-01-02.json`);
});

test("the export says when pefigo's own database couldn't hold its share changes", () => {
  const given = household();
  given["share_change"] = [row.shareChange("change-0000001", "acc-shares-0001", { date: 20500 })];
  const c = convert(file(given), "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(notesOn(bookOfExport(c)), []);
  c.entities.push({ type: "shareChange", id: "made-here-change-0001", fields: { account: c.entities.find((e) => e.type === "shareChange")!.fields["account"]!, date: "2026-02-16", shares: 5, price: 50, createdAt: 7 } });
  assert.deepEqual(notesOn(bookOfExport(c)), ["1 share change is on a day that its account has another on. pefi reads them all, and pefigo’s own database holds one a day."]);
});
