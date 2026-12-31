// What an import writes, against the real store and a server that merges as the real one does.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Store } from "platform/sync/store.ts";
import { currentBook, readBook } from "../src/model/book.ts";
import { latestInBook } from "../src/model/check.ts";
import { createEconomy, economies } from "../src/model/economy.ts";
import { plan, write, type Plan } from "../src/model/import.ts";
import { prefixOf } from "../src/model/ids.ts";
import { convert, toPefigo } from "../src/model/pefigo.ts";
import { creationStamp } from "../src/model/stamps.ts";
import { summarize } from "../src/model/summary.ts";
import { device, FakeServer } from "./fake.ts";
import { AT, AT_MS, file, household, large, row, type Tables } from "./made.ts";

// All of them before today, so that what a test changes in the store is after every export.
const LATER = "2026-01-02T12:00:00Z";
const EARLIER = "2025-12-01T12:00:00Z";

const planned = (store: Store, economy: string, tables: Tables, at = AT): Plan => plan(store, convert(file(tables, at), economy));

/** Imports, and returns what was planned. */
function importInto(store: Store, economy: string, tables: Tables, at = AT): Plan {
  const p = planned(store, economy, tables, at);
  write(store, p);
  return p;
}

/** How many of each kind an import adds, changes and removes, leaving out the kinds that it doesn't touch. */
function did(p: Plan): Record<string, string> {
  return Object.fromEntries(Object.entries(p.kinds).flatMap(([kind, c]) => (c.added + c.changed + c.removed > 0 ? [[kind, `+${c.added} ~${c.changed} -${c.removed}`]] : [])));
}

const total = (p: Plan, what: "found" | "added" | "changed" | "removed"): number => Object.values(p.kinds).reduce((sum, c) => sum + c[what], 0);

/** Every field of everything in an economy, to hold two devices against each other. */
function everything(store: Store, economy: string): string {
  return JSON.stringify(readBook(store, economy));
}

test("an import brings every row, and the summary agrees with the file", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  const p = planned(d.store, economy, household());
  assert.equal(total(p, "found"), 30);
  assert.equal(total(p, "added"), 30);
  assert.equal(total(p, "changed") + total(p, "removed") + p.kept, 0);
  assert.equal(p.settings, true);
  assert.equal(p.newer, undefined);
  assert.equal(p.early, false);
  assert.equal(p.ops.length, 31);
  // Nothing is there until it's written.
  assert.equal(readBook(d.store, economy)!.account.length, 0);
  assert.equal(write(d.store, p), 31);

  const book = readBook(d.store, economy)!;
  assert.equal(book.account.length, 4);
  assert.deepEqual(book.account.map((a) => a.name), ["Checking", "Mortgage", "Savings", "Shares"]);
  assert.equal(book.economy.name, "Home");
  assert.equal(book.economy.currency, "SEK");
  assert.equal(book.economy.forecastSamples, 2000);
  assert.equal(book.economy.importedAt, AT_MS);
  assert.deepEqual(latestInBook(book), { total: -1837499.5, accounts: 3, withoutBalance: 0, unreadable: 0 });

  const summary = summarize(book, p.converted);
  assert.equal(summary.agrees, true);
  assert.deepEqual(summary.tables.filter((t) => t.file !== t.here), []);
  assert.equal(summary.tables.reduce((sum, t) => sum + t.here, 0), 33);
  assert.deepEqual(summary.latest.here, summary.latest.file);
});

test("the summary says where an import and its file differ", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  const made = { format: "pefigo", version: 1, ...file(household()), checks: { rows: { account: 5 }, latest_balances_total: { total: -1837499.5, accounts: 3, without_snapshot: 0, unreadable: 0 } } };
  const p = plan(d.store, convert(made, economy));
  write(d.store, p);
  // The script counted an account that isn't in the file.
  const counted = summarize(readBook(d.store, economy)!, p.converted);
  assert.equal(counted.agrees, false);
  assert.deepEqual(counted.tables.find((t) => t.table === "account"), { table: "account", file: 4, counted: 5, here: 4 });

  // A balance that was changed here since makes the sums differ, by more than rounding.
  const balance = readBook(d.store, economy)!.balance.find((b) => b.amount === "12500.5")!;
  d.store.update(balance, { amount: "12500.52" });
  const fine = plan(d.store, convert(file(household()), economy));
  const changed = summarize(readBook(d.store, economy)!, fine.converted);
  assert.equal(changed.agrees, false);
  assert.equal(changed.latest.here.total, -1837499.48);
  assert.equal(changed.latest.file.total, -1837499.5);
  d.store.update(readBook(d.store, economy)!.balance.find((b) => b.id === balance.id)!, { amount: "12500.505" });
  assert.equal(summarize(readBook(d.store, economy)!, fine.converted).agrees, true);
});

test("importing the same file again changes nothing", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, household());
  const before = everything(d.store, economy);
  const version = d.store.version;

  const again = planned(d.store, economy, household());
  assert.deepEqual(did(again), {});
  assert.equal(again.ops.length, 0);
  assert.equal(again.settings, false);
  assert.equal(again.kept, 0);
  assert.equal(total(again, "found"), 30);
  assert.equal(write(d.store, again), 0);
  assert.equal(d.store.version, version);

  // And neither once it has been to the server and back.
  await d.sync();
  assert.equal(d.store.unsyncedCount, 0);
  assert.deepEqual(server.rejected, []);
  assert.equal(planned(d.store, economy, household()).ops.length, 0);
  assert.equal(everything(d.store, economy), before);
});

test("the economy reaches the server before what is in it, although that is older", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const p = plan(d.store, convert(file(household()), "00000000-0000-4000-8000-00000000000a"));
  assert.equal(write(d.store, p, "Imported"), 32);
  await d.store.reload();
  const sent = d.store.pending();
  assert.equal(sent[0]!.create, true);
  assert.equal(sent[0]!.stamp, creationStamp("00000000-0000-4000-8000-00000000000a"));
  assert.ok(sent.slice(1).every((op) => op.stamp.startsWith("019b796dd600")), "the time of the export"); // 1767268800000 in hex
  await d.sync();
  assert.deepEqual(server.rejected, []);
  assert.equal(server.entities.size, 31);
  assert.equal(economies(d.store)[0]!.name, "Imported");
});

test("two devices that import the same file before they sync have it once", async () => {
  const server = new FakeServer();
  const a = await device(server);
  const b = await device(server);
  const economy = createEconomy(a.store, "Home");
  await a.sync();
  await b.sync();

  const onA = importInto(a.store, economy, household());
  const onB = importInto(b.store, economy, household());
  // The same edits, to the stamp.
  assert.deepEqual(onB.ops, onA.ops);
  await a.sync();
  const seq = server.seq;
  await b.sync();
  assert.equal(server.seq, seq, "the second import changed nothing on the server");
  await a.sync();
  assert.deepEqual(server.rejected, []);
  assert.equal(server.entities.size, 31);
  assert.equal(everything(a.store, economy), everything(b.store, economy));
  assert.equal(readBook(a.store, economy)!.balance.length, 4);
  assert.equal(planned(b.store, economy, household()).ops.length, 0);
});

/** The household at a later export: a balance more, a new name, a transfer less. */
function later(): Tables {
  const tables = household();
  tables["account"]![0]!["name"] = "Everyday";
  tables["account_snapshot"]!.push(row.snapshot("acc-checking-01", 20514, "fixed(9000)"));
  tables["transfer_template"] = tables["transfer_template"]!.slice(0, 1);
  tables["app_setting"] = [row.setting("default_currency", "EUR")];
  return tables;
}

test("a newer export replaces what an older one said, and removes what pefigo no longer has", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economy = createEconomy(d.store, "Home");
  const P = prefixOf(economy);
  importInto(d.store, economy, household());
  await d.sync();

  const p = planned(d.store, economy, later(), LATER);
  assert.deepEqual(did(p), { account: "+0 ~1 -0", balance: "+1 ~0 -0", transfer: "+0 ~0 -1" });
  assert.equal(p.settings, true);
  assert.equal(p.kept, 0);
  assert.equal(p.newer, undefined);
  // Everything in the file is noted as seen in this export, and the transfer is deleted.
  assert.equal(p.ops.length, 30 + 1 + 1);
  write(d.store, p);
  await d.sync();
  assert.deepEqual(server.rejected, []);

  const book = readBook(d.store, economy)!;
  assert.equal(book.account.find((a) => a.id === `${P}-acc-checking-01`)!.name, "Everyday");
  assert.deepEqual(book.transfer.map((t) => t.name), ["Rent"]);
  assert.equal(server.fields(`${P}-transfer-deposit-0123456789abcde`)!["deleted"], true);
  assert.equal(book.balance.length, 5);
  assert.equal(book.economy.currency, "EUR");
  // A setting that pefigo no longer has is at its default again.
  assert.equal(book.economy.forecastSamples, null);
  assert.equal(latestInBook(book).total, 9000 + 150000 - 2000000);
  assert.equal(summarize(book, p.converted).agrees, true);
  assert.equal(planned(d.store, economy, later(), LATER).ops.length, 0);
});

test("an older export changes nothing that a newer one said", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, later(), LATER);
  const before = everything(d.store, economy);

  const p = planned(d.store, economy, household());
  assert.equal(p.newer, Date.parse(LATER));
  // The transfer that the newer export doesn't have was never here, so it comes.
  assert.deepEqual(did(p), { transfer: "+1 ~0 -0" });
  assert.equal(p.settings, false);
  // The account's name, the currency and the number of samples.
  assert.equal(p.kept, 3);
  write(d.store, p);
  const book = readBook(d.store, economy)!;
  assert.equal(book.account[0]!.name, "Everyday");
  assert.equal(book.balance.length, 5);
  assert.equal(book.transfer.length, 2);
  assert.equal(book.economy.currency, "EUR");
  assert.equal(book.economy.importedAt, Date.parse(LATER));
  // The newer export says that the transfer is gone, whichever came first.
  const again = planned(d.store, economy, later(), LATER);
  assert.deepEqual(did(again), { transfer: "+0 ~0 -1" });
  write(d.store, again);
  assert.equal(everything(d.store, economy), before);
});

test("the order of two exports doesn't matter, on two devices", async () => {
  const server = new FakeServer();
  const a = await device(server);
  const b = await device(server);
  const economy = createEconomy(a.store, "Home");
  await a.sync();
  await b.sync();
  importInto(a.store, economy, household());
  importInto(b.store, economy, later(), LATER);
  await b.sync();
  await a.sync();
  await b.sync();
  assert.deepEqual(server.rejected, []);
  assert.equal(everything(a.store, economy), everything(b.store, economy));
  const book = readBook(a.store, economy)!;
  assert.equal(book.account[0]!.name, "Everyday");
  assert.equal(book.economy.currency, "EUR");
  // Device a didn't know that the transfer was gone from pefigo. The next import of the newer file says so.
  assert.equal(book.transfer.length, 2);
  const p = importInto(a.store, economy, later(), LATER);
  assert.deepEqual(did(p), { transfer: "+0 ~0 -1" });
  assert.equal(p.ops.length, 1);
});

test("what was changed here after the export stays, and what was changed before it is replaced", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, household(), EARLIER);
  const find = (name: string) => readBook(d.store, economy)!.account.find((a) => a.name === name)!;

  // The clock of the device says today, which is after every export here.
  d.store.update(find("Checking"), { name: "Wallet" });
  d.store.update(find("Savings"), { isk: false });
  const mine = d.store.create("account", economy, { name: "Made here" });
  await d.sync();

  const tables = household();
  tables["account"]![0]!["balance_upper_limit"] = 50000;
  tables["account"]![1]!["name"] = "Buffer";
  const p = planned(d.store, economy, tables);
  // The limit is new. The names and the ISK were changed here since.
  assert.deepEqual(did(p), { account: "+0 ~2 -0" });
  assert.equal(p.kept, 2);
  write(d.store, p);
  await d.sync();
  assert.deepEqual(server.rejected, []);
  const book = readBook(d.store, economy)!;
  const checking = book.account.find((a) => a.id.endsWith("acc-checking-01"))!;
  assert.deepEqual([checking.name, checking.upperLimit], ["Wallet", 50000]);
  const savings = book.account.find((a) => a.id.endsWith("acc-savings-002"))!;
  assert.deepEqual([savings.name, savings.isk], ["Buffer", false]);
  // What was made here is no part of any export, and is left alone.
  assert.equal(book.account.find((a) => a.id === mine)!.name, "Made here");
  assert.equal(book.account.length, 5);
  // The check counts what came from pefigo, and has it all.
  assert.equal(summarize(book, p.converted).agrees, true);
  assert.equal(toPefigo(book).tables["account"]!.length, 5);
});

test("what was deleted in pefigo goes, unless it was changed here since", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, household(), EARLIER);
  const book = () => readBook(d.store, economy)!;
  // An edit today, which is after the next export.
  d.store.update(book().bill[0]!, { notes: "Check the meter" });

  const tables = household();
  tables["bill"] = [];
  tables["special_date"] = [];
  tables["account_snapshot"] = tables["account_snapshot"]!.slice(1);
  const p = planned(d.store, economy, tables);
  assert.deepEqual(did(p), { balance: "+0 ~0 -1", specialDate: "+0 ~0 -1" });
  assert.equal(p.kept, 1);
  write(d.store, p);
  assert.equal(book().specialDate.length, 0);
  assert.equal(book().balance.length, 3);
  assert.deepEqual(book().bill.map((b) => b.notes), ["Check the meter"]);
  // It is asked again every time, and stays.
  assert.equal(planned(d.store, economy, tables).kept, 1);
  assert.equal(planned(d.store, economy, tables).ops.length, 0);
});

test("what was deleted here stays deleted, until pefigo has it in a later export", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, household(), EARLIER);
  const book = () => readBook(d.store, economy)!;
  d.store.remove(book().specialDate[0]!);
  assert.equal(book().specialDate.length, 0);

  // The export from before the deletion doesn't bring it back, whether it's the same or another.
  const same = importInto(d.store, economy, household(), EARLIER);
  assert.deepEqual([same.ops.length, same.kept], [0, 1]);
  const next = importInto(d.store, economy, household());
  assert.deepEqual(did(next), {});
  assert.equal(next.kept, 1);
  assert.equal(book().specialDate.length, 0);

  // One that pefigo made after it does: there it is still.
  const p = planned(d.store, economy, household(), new Date(Date.now() + 30_000).toISOString());
  assert.deepEqual(did(p), { specialDate: "+1 ~0 -0" });
  write(d.store, p);
  assert.equal(book().specialDate.length, 1);
});

/** The household with two Transfer Templates that pefigo leaves out of its Cashflows by their name. */
function withMealCard(): Tables {
  const tables = household();
  tables["transfer_template"]!.push(row.transfer("transfer-card-0123456789abcdef01", { name: "Matkort" }), row.transfer("transfer-lunch-0123456789abcdef0", { name: "Lunch on Matkort" }));
  return tables;
}

const leftOut = (store: Store, economy: string): Record<string, boolean> => Object.fromEntries(readBook(store, economy)!.transfer.map((t) => [t.name, t.noCashflow]));

test("an import leaves a transfer with Matkort in its name out of the Cashflows, with an edit from before every other", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economy = "00000000-0000-4000-8000-00000000000c";
  const p = plan(d.store, convert(file(withMealCard()), economy));
  // 32 entities and the settings, and one more edit for each of the two.
  assert.equal(p.ops.length, 35);
  assert.deepEqual(did(p), { ...did(planned(d.store, economy, household())), transfer: "+4 ~0 -0" });
  const assumed = p.ops.filter((op) => "noCashflow" in op.fields);
  assert.deepEqual(assumed.map((op) => [op.id.slice(23), op.fields]), [["transfer-card-0123456789abcdef01", { noCashflow: true }], ["transfer-lunch-0123456789abcdef0", { noCashflow: true }]]);
  // At the very first time, and after the edit that makes the economy, which has to reach the server first.
  for (const op of assumed) assert.ok(op.stamp.startsWith("000000000000") && op.stamp > creationStamp(economy), op.stamp);
  assert.notEqual(assumed[0]!.stamp, assumed[1]!.stamp);

  write(d.store, p, "Imported");
  await d.store.reload();
  assert.deepEqual(d.store.pending().slice(0, 3).map((op) => op.stamp), [creationStamp(economy), ...assumed.map((op) => op.stamp).sort()]);
  await d.sync();
  assert.deepEqual(server.rejected, []);
  assert.deepEqual(leftOut(d.store, economy), { Rent: false, Deposit: false, Matkort: true, "Lunch on Matkort": true });
  assert.equal(server.fields(assumed[0]!.id)!["noCashflow"], true);

  // The same file again, and on another device: the same edits, which change nothing.
  assert.equal(planned(d.store, economy, withMealCard()).ops.length, 0);
  const other = await device(server);
  assert.deepEqual(plan(other.store, convert(file(withMealCard()), economy)).ops, p.ops);
  await other.sync();
  assert.equal(planned(other.store, economy, withMealCard()).ops.length, 0);
});

test("what was imported before a transfer could say so is left out of the Cashflows by importing again", async () => {
  for (const [again, at] of [["the same file", AT], ["a newer file", LATER]] as const) {
    const server = new FakeServer();
    const d = await device(server);
    const economy = createEconomy(d.store, "Home");
    // As the import was: only what the file says, at the time of the export.
    const first = planned(d.store, economy, withMealCard());
    const then = first.ops.filter((op) => !("noCashflow" in op.fields));
    assert.equal(then.length, first.ops.length - 2);
    write(d.store, { ...first, ops: then });
    await d.sync();
    assert.deepEqual(leftOut(d.store, economy), { Rent: false, Deposit: false, Matkort: false, "Lunch on Matkort": false }, again);
    assert.ok([...server.entities.values()].every((e) => !("noCashflow" in e.fields)));

    const p = planned(d.store, economy, withMealCard(), at);
    assert.deepEqual(did(p), { transfer: "+0 ~2 -0" }, again);
    assert.equal(p.ops.filter((op) => "noCashflow" in op.fields).length, 2, again);
    // The same file has nothing else to say.
    if (at === AT) assert.equal(p.ops.length, 2);
    assert.equal(p.kept, 0);
    write(d.store, p);
    await d.sync();
    assert.deepEqual(server.rejected, []);
    assert.deepEqual(leftOut(d.store, economy), { Rent: false, Deposit: false, Matkort: true, "Lunch on Matkort": true }, again);
    assert.equal(planned(d.store, economy, withMealCard(), at).ops.length, 0, again);
  }
});

test("a later export doesn't turn the switch on again that was turned off here, nor off what was turned on here", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economy = createEconomy(d.store, "Home");
  importInto(d.store, economy, withMealCard(), EARLIER);
  const find = (name: string) => readBook(d.store, economy)!.transfer.find((t) => t.name === name)!;
  // Changed here between the two exports: an edit with a stamp of that time, as another device would have made it then.
  const between = (Date.parse(EARLIER) + 86_400_000).toString(16).padStart(12, "0");
  const card = find("Matkort");
  d.store.apply([
    { type: "transfer", id: card.id, scope: economy, fields: { noCashflow: false, amount: "1700" }, stamp: `${between}0000-otherdev` },
    { type: "transfer", id: find("Rent").id, scope: economy, fields: { noCashflow: true }, stamp: `${between}0001-otherdev` },
  ]);
  await d.sync();
  assert.deepEqual(leftOut(d.store, economy), { Rent: true, Deposit: false, Matkort: false, "Lunch on Matkort": true });

  // The later export replaces the amount, which it has a say about, and leaves the switches, which it has none about.
  const p = planned(d.store, economy, withMealCard(), LATER);
  assert.equal(p.ops.some((op) => "noCashflow" in op.fields), false);
  assert.equal(p.kept, 0);
  write(d.store, p);
  await d.sync();
  assert.deepEqual(server.rejected, []);
  assert.equal(find("Matkort").amount, "1500");
  assert.deepEqual(leftOut(d.store, economy), { Rent: true, Deposit: false, Matkort: false, "Lunch on Matkort": true });

  // A name that gets Matkort in pefigo later turns the switch on, where nobody has touched it. One that loses it keeps what it has.
  const renamed = withMealCard();
  renamed["transfer_template"]![1]!["name"] = "Matkort deposit";
  renamed["transfer_template"]![3]!["name"] = "Lunch";
  importInto(d.store, economy, renamed, "2026-01-03T12:00:00Z");
  assert.deepEqual(leftOut(d.store, economy), { Rent: true, "Matkort deposit": true, Matkort: false, Lunch: true });
});

test("an export from the future is refused when it comes to writing", async () => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Home");
  const p = plan(d.store, convert(file(household()), economy), AT_MS - 61_000);
  assert.equal(p.early, true);
  assert.throws(() => write(d.store, p), /from the future/);
  assert.equal(readBook(d.store, economy)!.account.length, 0);
  assert.equal(plan(d.store, convert(file(household()), economy), AT_MS - 59_000).early, false);
});

test("a first sync of 10 000 edits goes through in pieces, the economy first", async () => {
  const server = new FakeServer();
  const d = await device(server);
  const economyId = "00000000-0000-4000-8000-00000000000b";
  const p = plan(d.store, convert(file(large(100, 99)), economyId));
  assert.equal(p.ops.length, 100 + 9900 + 1);
  assert.equal(new Set(p.ops.map((op) => op.stamp)).size, p.ops.length);
  write(d.store, p, "Large");
  await d.sync();
  assert.deepEqual(server.rejected, []);
  assert.equal(d.store.unsyncedCount, 0);
  assert.equal(server.entities.size, 10_001);
  // 200 edits at a time, and the first of all makes the economy.
  assert.equal(server.requests.filter((r) => r.ops.length > 0).length, Math.ceil(10_002 / 200));
  assert.ok(server.requests.every((r) => r.ops.length <= 200));
  assert.equal(server.requests[0]!.ops[0]!.create, true);

  const other = await device(server);
  await other.sync();
  const book = readBook(other.store, economyId)!;
  assert.equal(book.balance.length, 9900);
  // Every account's last balance is its number times 1000, and 98.
  assert.equal(latestInBook(book).total, (99 * 100) / 2 * 1000 + 100 * 98);
  assert.equal(summarize(book, p.converted).agrees, true);
  assert.equal(plan(other.store, p.converted).ops.length, 0);
});

test("the Book of 10 000 rows is built quickly, and only when something changed", async (t) => {
  const d = await device(new FakeServer());
  const economy = createEconomy(d.store, "Large");
  importInto(d.store, economy, large(100, 99));
  const times: number[] = [];
  for (let i = 0; i < 7; i++) {
    const started = performance.now();
    assert.equal(readBook(d.store, economy)!.balance.length, 9900);
    times.push(performance.now() - started);
  }
  const median = times.sort((a, b) => a - b)[3]!;
  t.diagnostic(`a Book of 10 000 rows is built in ${median.toFixed(1)} ms`);
  assert.ok(median < 100, `building took ${median.toFixed(1)} ms`);

  const book = currentBook(d.store, economy);
  assert.equal(currentBook(d.store, economy), book, "the same Book until something changes");
  d.store.update(book!.account[0]!, { name: "Renamed" });
  const next = currentBook(d.store, economy)!;
  assert.notEqual(next, book);
  assert.equal(next.account[0]!.name, "Renamed");
  // In the order of the ids, on every device.
  assert.deepEqual(next.account.slice(0, 3).map((a) => a.id.slice(23)), ["acc-00000000000", "acc-00000000001", "acc-00000000002"]);
});
