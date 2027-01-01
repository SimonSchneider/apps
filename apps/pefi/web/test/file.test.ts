// The file that the app saves, as a copy of everything: an economy made as the
// screens make one (file-made.ts), saved, and opened as the app opens one.
// Every field of every type comes back, and the numbers worked out from the
// copy are those of the original.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Store } from "platform/sync/store.ts";
import { dayOf } from "../src/calc/day.ts";
import { billAccounts, budget, household, netWorth, ratesOf, salaries, startupShares, transferTemplates } from "../src/calc/plans/index.ts";
import { kinds, readBook, type Book, type Kind } from "../src/model/book.ts";
import { creation, economies } from "../src/model/economy.ts";
import { fileName, openSaved, readSaved, savedFile, type Saved } from "../src/model/file.ts";
import { balanceId, rateId } from "../src/model/ids.ts";
import { defaults, type Types } from "../src/schema.gen.ts";
import { references } from "../src/ui/edit.ts";
import { ownerGiven } from "./calc-cases-owner.ts";
import { device, FakeServer } from "./fake.ts";
import { madeInApp, MADE_TODAY } from "./file-made.ts";
import { file, household as pefigoHousehold } from "./made.ts";
import { convert, importedId } from "./pefigo.ts";

type AnyRow = { id: string; type: string } & Record<string, unknown>;

const rowsOf = (book: Book, kind: Kind): AnyRow[] => book[kind] as unknown as AnyRow[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An economy that was brought over from pefigo, with the ids that those have: the made-up household, with other names than what is made here has. */
function fromPefigo(store: Store): { economy: string; account: string; transfer: string } {
  const economy = crypto.randomUUID();
  const tables = pefigoHousehold();
  for (const rows of Object.values(tables)) for (const row of rows) if (typeof row["name"] === "string") row["name"] = `Old ${row["name"]}`;
  store.apply([creation(economy, "Vårt hem")]);
  store.batch(() => {
    for (const e of convert(file(tables), economy).entities) store.put(e.type, e.id, economy, { ...e.assumed, ...e.fields } as Partial<Types[Kind]>);
  });
  return { economy, account: importedId(economy, "acc-checking-01")!, transfer: importedId(economy, "transfer-rent-0123456789abcdef01")! };
}

/** The two economies that are copied: one that was only ever here, and one that went on here after it came from pefigo. */
const which2 = ["made here", "made here on top of what came from pefigo"] as const;

/** The original, and a copy of it: its file opened on a device that has nothing. */
async function both(which: (typeof which2)[number] = "made here") {
  const d = await device(new FakeServer());
  const made = madeInApp(d.store, which === "made here" ? undefined : fromPefigo(d.store));
  const book = readBook(d.store, made.id)!;
  const text = JSON.stringify(savedFile(book));
  const server = new FakeServer();
  const other = await device(server);
  const [fresh] = openSaved(other.store, readSaved(text)!);
  return { d, made, book, text, server, other, fresh: fresh!, copy: readBook(other.store, fresh!)! };
}

/** The id in the copy of every thing of the original. The ids of the copy are new, and in the order of the old ones. */
function idsIn(book: Book, copy: Book): Map<string, string> {
  const ids = new Map<string, string>([[book.economy.id, copy.economy.id]]);
  for (const kind of kinds) {
    if (kind === "balance" || kind === "rate") continue;
    assert.equal(rowsOf(copy, kind).length, rowsOf(book, kind).length, `how many of ${kind}`);
    rowsOf(book, kind).forEach((row, i) => ids.set(row.id, rowsOf(copy, kind)[i]!.id));
  }
  for (const row of book.balance) ids.set(row.id, balanceId(ids.get(row.account!)!, row.date));
  for (const row of book.rate) ids.set(row.id, rateId(copy.economy.id, row.currency));
  return ids;
}

test("the economy has every type of the schema, and a value in every field that a screen writes", async () => {
  const { book } = await both();
  for (const kind of kinds) {
    assert.ok(rowsOf(book, kind).length > 0, kind);
    for (const [field, empty] of Object.entries(defaults[kind])) {
      // No screen writes these two: they are of what was brought over from pefigo.
      if (field === "importedAt" || (kind === "transfer" && field === "order")) continue;
      assert.ok(rowsOf(book, kind).some((row) => row[field] !== empty), `no ${kind} has a ${field}`);
    }
  }
  // Made here: every id is the store's random one, or follows from one.
  for (const kind of kinds) for (const row of rowsOf(book, kind)) assert.ok(kind === "balance" || kind === "rate" || UUID.test(row.id), `${kind} ${row.id}`);
});

for (const which of which2) {
  test(`a copy has every field of every thing as it was: ${which}`, async () => {
    const { book, copy, fresh, server, other, text } = await both(which);
    const old = which !== "made here";
    // The server takes every edit, and another device has the same copy from it.
    await other.sync();
    assert.deepEqual(server.rejected, []);
    const second = await device(server);
    await second.sync();
    assert.equal(JSON.stringify(readBook(second.store, fresh)), JSON.stringify(copy));

    const ids = idsIn(book, copy);
    let compared = 0;
    for (const kind of kinds) {
      const copies = new Map(rowsOf(copy, kind).map((row) => [row.id, row]));
      assert.equal(copies.size, rowsOf(book, kind).length, `how many of ${kind}`);
      const refs = references[kind] as Record<string, unknown>;
      for (const row of rowsOf(book, kind)) {
        const twin = copies.get(ids.get(row.id)!);
        assert.ok(twin, `${kind} ${String(row["name"] ?? row.id)} is in the copy`);
        for (const field of Object.keys(defaults[kind])) {
          const was: unknown = row[field];
          // What refers to another thing refers to that thing's copy.
          assert.deepEqual(twin[field], field in refs && typeof was === "string" ? ids.get(was) : was, `${kind}.${field} of ${String(row["name"] ?? row.id)}`);
          compared++;
        }
      }
    }
    // Nothing in the copy has the id it had, and the new ids are in the order of the old ones, also between what came
    // from pefigo and what was made here: so what the order of two ids decides is decided the same.
    const plain = kinds.filter((kind) => kind !== "balance" && kind !== "rate").flatMap((kind) => rowsOf(book, kind).map((row) => row.id));
    for (const id of plain) assert.ok(ids.get(id) !== id && UUID.test(ids.get(id)!), id);
    const inOrder = plain.sort().map((id) => ids.get(id)!);
    assert.deepEqual([...inOrder].sort(), inOrder);
    assert.equal(new Set(inOrder).size, plain.length);
    // 78 things, each with every field of its type: 729 values. On top of the household's 30: a balance of an old account,
    // and a transfer and an End.
    assert.equal(ids.size - 1, old ? 78 + 30 + 3 : 78);
    if (!old) assert.equal(compared, 729);
    // The economy's own: its settings and its name come over. When it was made is its own.
    const [e, c] = [book.economy, copy.economy];
    assert.deepEqual([c.name, c.currency, c.forecastSamples, c.forecastInterval, c.forecastStartDays], [e.name, e.currency, e.forecastSamples, e.forecastInterval, e.forecastStartDays]);
    assert.deepEqual([e.name, e.currency, e.forecastSamples, e.forecastInterval, e.forecastStartDays], ["Vårt hem", "SEK", 500, "*-*-01", "*-*-25"]);
    if (old) {
      // What came from pefigo and what was made here refer to each other in the copy as they did.
      const [rent, savings] = [copy.transfer.find((t) => t.name === "Old Rent")!, copy.account.find((a) => a.name === "Savings")!];
      assert.equal(rent.to, savings.id);
      assert.equal(copy.transfer.find((t) => t.name === "To the old account")!.to, ids.get(importedId(book.economy.id, "acc-checking-01")!));
      assert.ok(copy.transferEnd.some((end) => end.transfer === rent.id && end.date === "2031-01-01"));
    }

    // Opening the file once more makes one more economy, and leaves the first copy as it is.
    const before = JSON.stringify(copy);
    const [again] = openSaved(other.store, readSaved(text)!);
    assert.notEqual(again, fresh);
    assert.equal(economies(other.store).length, 2);
    assert.equal(JSON.stringify(readBook(other.store, fresh)), before);
    assert.equal(readBook(other.store, again!)!.account.length, copy.account.length);
  });

  test(`the numbers worked out from a copy are those of the original: ${which}`, async () => {
    const { book, copy } = await both(which);
    const back = new Map([...idsIn(book, copy)].map(([was, is]) => [is, was]));
    // The longest first, as the id of a balance ends with that of its account.
    const known = new RegExp([...back.keys()].sort((a, b) => b.length - a.length).join("|"), "g");
    // Each in the words of the original: the same thing has the same id in both.
    const said = (of: Book): Record<string, string> => {
      const given = { ...ownerGiven(), today: dayOf(MADE_TODAY), rates: ratesOf(of) };
      const h = household(of, given);
      const plain = (value: unknown): string => {
        const text = JSON.stringify(value, (_, v: unknown) => (v === undefined ? "undefined" : typeof v === "number" && !Number.isFinite(v) ? String(v) : v));
        return of === book ? text : text.replace(known, (id) => back.get(id)!);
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
  });
}

test("opened where the economy still is, a file makes a copy with a name that says so, and changes nothing else", async () => {
  const { d, made, book, text } = await both();
  const before = JSON.stringify(book);
  const [copy] = openSaved(d.store, readSaved(text)!, 1_800_000_000_000);
  assert.notEqual(copy, made.id);
  assert.equal(JSON.stringify(readBook(d.store, made.id)), before);
  const there = readBook(d.store, copy!)!;
  assert.deepEqual([there.economy.name, there.economy.createdAt], ["Vårt hem (copy)", 1_800_000_000_000]);
  assert.equal(there.account.length, book.account.length);
  // The newest is the last of the list that the app shows.
  assert.deepEqual(economies(d.store).map((e) => e.id), [made.id, copy]);
});

test("a backup that a program fetched opens too: it leaves out what is empty, and has every economy of the account", async () => {
  const { text } = await both();
  const { entities } = JSON.parse(text) as { entities: Saved[] };
  const root = entities.find((e) => e.type === "economy")!;
  const sparse = entities.map((e) => ({ ...e, fields: Object.fromEntries(Object.entries(e.fields).filter(([, value]) => value !== null && value !== "" && value !== false)) }));
  const second: Saved[] = [
    { id: "11111111-1111-4111-8111-111111111111", type: "economy", scope: "11111111-1111-4111-8111-111111111111", fields: { name: "Sommarhuset" } },
    { id: "22222222-2222-4222-8222-222222222222", type: "account", scope: "11111111-1111-4111-8111-111111111111", fields: { name: "Boat fund" } },
  ];
  const backup = JSON.stringify({ user: "someone", entities: [...sparse, ...second], households: {} });
  const d = await device(new FakeServer());
  const made = openSaved(d.store, readSaved(backup)!);
  assert.equal(made.length, 2);
  const [first, other] = made.map((id) => readBook(d.store, id)!);
  assert.equal(first!.economy.name, root.fields["name"]);
  assert.equal(first!.account.length, entities.filter((e) => e.type === "account").length);
  assert.deepEqual([other!.economy.name, other!.account.map((a) => a.name)], ["Sommarhuset", ["Boat fund"]]);
  // What a field has when nothing is said is what the schema gives it.
  assert.deepEqual([other!.account[0]!.isk, other!.account[0]!.upperLimit, other!.account[0]!.payoutPattern], [false, null, ""]);
});

test("what isn't a file of Pefi is told apart, and what a file has that doesn't fit is left out", async () => {
  for (const text of ["", "not JSON", "null", "[]", "{}", '{"entities":{}}', '{"entities":[]}']) assert.equal(readSaved(text), undefined, text);
  // Another app's file has entities too, and none that is an economy.
  assert.equal(readSaved(JSON.stringify({ entities: [{ id: "p1234567", type: "plan", scope: "p1234567", fields: { name: "Plan" } }] })), undefined);
  assert.equal(readSaved(JSON.stringify({ entities: [{ id: "a1234567", type: "account", scope: "e1234567", fields: { name: "Alone" } }] })), undefined);

  const E = "e0000000-0000-4000-8000-000000000000";
  const inE = (id: string, type: string, fields: Record<string, unknown>) => ({ id, type, scope: E, fields });
  const given = {
    entities: [
      { id: E, type: "economy", scope: E, fields: { name: "  ", currency: "SEK", forecastSamples: "many", unknown: 1 } },
      inE("acc-0001", "account", { name: "x".repeat(300), isk: "yes", upperLimit: 5000, accountType: "type-0001", category: "gone-0001", event: null }),
      inE("type-0001", "accountType", { name: "Everyday", color: 7 }),
      inE("acc-0002", "account", { name: "Deleted", deleted: true }),
      // Of an account that the file doesn't have, and of one that it has.
      inE("bal-0001", "balance", { account: "acc-0002", date: "2026-01-01", amount: "1" }),
      inE("bal-0002", "balance", { account: "acc-0001", date: "2026-01-01", amount: "100" }),
      inE("bal-0003", "balance", { account: "acc-0001", date: "no day", amount: "100" }),
      inE("bal-0004", "balance", { account: null, date: "2026-01-02", amount: "100" }),
      // A transfer goes with its account, and only loses a category that isn't there. A reference to another type of thing is none.
      inE("tra-0001", "transfer", { name: "Orphan", from: "acc-0002", to: null }),
      inE("tra-0002", "transfer", { name: "Kept", from: "acc-0001", to: null, category: "type-0001", noCashflow: true, priority: 2 }),
      inE("end-0001", "transferEnd", { transfer: "tra-0001", date: "2030-01-01" }),
      inE("rate-0001", "rate", { currency: "EUR", rate: 11.5, date: "" }),
      inE("rate-0002", "rate", { currency: "euro", rate: 11.5, date: "" }),
      inE("new-0001", "somethingNew", { name: "From a later version" }),
      { id: 5, type: "account", scope: E, fields: {} },
      null,
      "text",
    ],
  };
  const d = await device(new FakeServer());
  const server = new FakeServer();
  const other = await device(server);
  for (const on of [d, other]) {
    const [id] = openSaved(on.store, readSaved(JSON.stringify(given))!);
    const book = readBook(on.store, id!)!;
    assert.deepEqual([book.economy.name, book.economy.currency, book.economy.forecastSamples], ["Economy", "SEK", null]);
    assert.deepEqual(book.account.map((a) => [a.name.length, a.isk, a.upperLimit, a.category, a.accountType]), [[200, false, 5000, null, book.accountType[0]!.id]]);
    assert.deepEqual(book.accountType.map((t) => [t.name, t.color]), [["Everyday", ""]]);
    assert.deepEqual(book.balance.map((b) => [b.id, b.amount]), [[balanceId(book.account[0]!.id, "2026-01-01"), "100"]]);
    assert.deepEqual(book.transfer.map((t) => [t.name, t.from, t.category, t.noCashflow, t.priority]), [["Kept", book.account[0]!.id, null, true, 2]]);
    assert.deepEqual(book.transferEnd, []);
    assert.deepEqual(book.rate.map((r) => [r.id, r.currency, r.rate]), [[rateId(id!, "EUR"), "EUR", 11.5]]);
  }
  // The server takes all of it.
  await other.sync();
  assert.deepEqual(server.rejected, []);
});

test("the file is named after the economy and the day", () => {
  assert.equal(fileName("Vårt hem", "2026-12-31"), "pefi-vart-hem-2026-12-31.json");
  assert.equal(fileName("  Économie & Co. 2  ", "2026-01-02"), "pefi-economie-co-2-2026-01-02.json");
  assert.equal(fileName("家計", "2026-01-02"), "pefi-economy-2026-01-02.json");
  assert.equal(fileName("a".repeat(60), "2026-01-02"), `pefi-${"a".repeat(40)}-2026-01-02.json`);
});
