// Deleting something with what depends on it, moving entries between Events,
// and undoing both.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Row } from "platform/sync/store.ts";
import { kinds, readBook, type Book, type Kind } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { tables } from "../src/model/pefigo.ts";
import { defaults } from "../src/schema.gen.ts";
import { alsoRemoved, deleteWithUndo, dissolving, eventDates, make, makeWithUndo, movedDates, moving, oneDate, references, removing, toOrdinary, unmake, type Rule } from "../src/ui/edit.ts";
import { kindNouns } from "../src/ui/names.ts";
import { device, FakeServer } from "./fake.ts";

// ---- the table against the schema -------------------------------------------------

/** Every reference the schema declares, read from where it is declared: type, then field. */
function declared(): Map<string, string[]> {
  const go = readFileSync(new URL("../../internal/schema/schema.go", import.meta.url), "utf8");
  const found = new Map<string, string[]>();
  let type: string | undefined;
  for (const line of go.split("\n")) {
    const named = /^\t\{Name: "(\w+)"/.exec(line);
    if (named) {
      type = named[1]!;
      found.set(type, []);
    }
    const ref = /^\t\t\{Name: "(\w+)", Kind: Ref\b/.exec(line);
    if (ref && type) found.get(type)!.push(ref[1]!);
  }
  return found;
}

test("every reference in the schema has its rule, and there is no rule for anything else", () => {
  const schema = declared();
  schema.delete("economy");
  assert.deepEqual([...schema.keys()].sort(), [...kinds].sort(), "the schema's types were read");
  assert.deepEqual(Object.keys(references).sort(), [...kinds].sort());
  let count = 0;
  for (const kind of kinds) {
    assert.deepEqual(Object.keys(references[kind]).sort(), schema.get(kind)!.sort(), kind);
    for (const rule of Object.values(references[kind]) as Rule[]) {
      assert.ok(kinds.includes(rule.to), `${kind} refers to ${rule.to}`);
      count++;
    }
  }
  // pefigo's database has 44 foreign keys: these, account.owner_id, which is unused, and the one that ties a startup's settings to its account.
  assert.equal(count, 42);
});

test("every rule points where the import says the column points", () => {
  const typeOf = new Map(Object.entries(tables).map(([table, { type }]) => [table, type]));
  let checked = 0;
  for (const { type, columns } of Object.values(tables)) {
    for (const column of Object.values(columns)) {
      if (column.is !== "ref") continue;
      const rule = (references[type] as Record<string, Rule>)[column.field];
      assert.equal(rule?.to, typeOf.get(column.to), `${type}.${column.field}`);
      checked++;
    }
  }
  // All but balance.account, whose table the import reads on its own.
  assert.equal(checked, 41);
});

test("the rules are pefigo's ON DELETE", () => {
  const rules = Object.entries(references).flatMap(([kind, fields]) => Object.entries(fields as Record<string, Rule>).map(([name, rule]) => `${kind}.${name} ${rule.then} with ${rule.to}`));
  // Read from the database that pefigo's 34 migrations make, with PRAGMA foreign_key_list.
  const cleared = [
    "account.accountType",
    "account.category",
    "account.payoutTo",
    "transfer.category",
    "salary.to",
    "salary.pension",
    "salary.category",
    "billAccount.from",
    "bill.category",
    "shareChange.cash",
  ];
  for (const rule of rules) {
    const [reference, then] = rule.split(" ");
    assert.equal(then, cleared.includes(reference!) ? "clear" : "delete", rule);
  }
});

test("everything that has an event says which of its dates are days after it", () => {
  for (const kind of kinds) {
    const fields = Object.keys(defaults[kind]);
    assert.equal(eventDates[kind] !== undefined, fields.includes("event"), kind);
    const offsets = fields.filter((name) => /offset$/i.test(name)).sort();
    const dates = eventDates[kind] ?? {};
    const known = [dates.first, dates.end, dates.once].flatMap((pair) => (pair ? [pair] : []));
    assert.deepEqual(known.map((pair) => pair[1]).sort(), offsets, kind);
    for (const [name, offset] of known) assert.ok(fields.includes(name) && fields.includes(offset), `${kind}.${name}`);
    if (dates.owner) assert.equal((references[kind] as Record<string, Rule>)[dates.owner]?.then, "delete", `${kind}.${dates.owner}`);
  }
});

test("every kind has a word for one and for several", () => {
  for (const kind of kinds) assert.equal(kindNouns[kind].length, 2);
});

// ---- deleting ---------------------------------------------------------------------

/** A made-up economy with one of everything, on a device of its own. */
async function economy() {
  const server = new FakeServer();
  const d = await device(server);
  const { store } = d;
  const id = createEconomy(store, "Home");
  const ids = store.batch(() => {
    const make = <K extends Kind>(kind: K, fields: Partial<Row<K>>) => store.create(kind, id, fields as never);
    const type = make("accountType", { name: "Savings" });
    const category = make("category", { name: "Housing" });
    const event = make("event", { name: "Apartment", date: "2027-03-01" });
    const other = make("event", { name: "Child", date: "2028-06-15" });
    const checking = make("account", { name: "Checking", accountType: type });
    const savings = make("account", { name: "Savings", accountType: type, category, payoutTo: checking });
    const mortgage = make("account", { name: "Mortgage", event });
    const shares = make("account", { name: "Shares", startup: true });
    make("balance", { account: checking, date: "2026-12-01", amount: "10000" });
    make("balance", { account: checking, date: "2026-12-31", amount: "12500.5" });
    make("balance", { account: savings, date: "2026-12-31", amount: "uniform(100000,200000)" });
    make("growth", { account: savings, model: "fixed", rate: "0.03", start: "2026-01-01" });
    make("growth", { account: mortgage, model: "fixed", rate: "0.04", startOffset: 0, endOffset: 3650, event });
    const rent = make("transfer", { name: "Rent", from: checking, category, recurrence: "*-*-25", start: "2026-01-01" });
    make("transferEnd", { transfer: rent, offset: -1, event });
    const save = make("transfer", { name: "Save", from: checking, to: savings, recurrence: "*-*-26", start: "2026-01-01" });
    const deposit = make("transfer", { name: "Deposit", from: savings, to: mortgage, onceOffset: 20, startOffset: 0, event });
    const interest = make("transfer", { name: "Interest", from: checking, to: mortgage, recurrence: "*-*-28", startOffset: 30, event });
    make("transferEnd", { transfer: interest, offset: 3650, event });
    make("transferEnd", { transfer: interest, offset: 100, event: other });
    const salary = make("salary", { name: "Acme", to: checking, pension: savings, category, recurrence: "*-*-25" });
    make("salaryAmount", { salary, amount: "40000", start: "2026-01-01" });
    make("salaryAmount", { salary, amount: "45000", startOffset: 0, event: other });
    make("salaryAdjustment", { salary, start: "2026-01-01", vacationDays: 25 });
    make("partialLeave", { salary, startOffset: 30, endOffset: 200, event: other });
    make("fullLeave", { salary, startOffset: 0, endOffset: 30, event: other });
    make("salaryEnd", { salary, date: "2040-01-01" });
    const bills = make("billAccount", { name: "Home", from: checking, recurrence: "*-*-27" });
    const power = make("bill", { name: "Power", billAccount: bills, category });
    make("billAmount", { bill: power, amount: "800", period: "monthly", start: "2026-01-01" });
    make("billEnd", { bill: power, date: "2030-01-01" });
    make("round", { account: shares, date: "2026-06-01", valuation: 1e7, shares: 1e6 });
    make("shareChange", { account: shares, date: "2026-06-02", shares: 100, price: 1000, cash: checking });
    make("option", { account: shares, source: checking, shares: 50, strike: 5 });
    make("specialDate", { name: "Retirement", date: "2050-01-01" });
    make("yearlyParams", { start: "2026-01-01", prisbasbelopp: 59200 });
    return { type, category, event, other, checking, savings, mortgage, shares, rent, save, deposit, interest, salary, bills, power };
  });
  const book = (): Book => readBook(store, id)!;
  return { ...d, server, id, ids, book };
}

const of = <K extends Kind>(book: Book, kind: K, id: string): Row<K> => (book[kind] as unknown as Row<K>[]).find((row) => row.id === id)!;
const counts = (book: Book): Record<string, number> => Object.fromEntries(kinds.map((kind) => [kind, book[kind].length]));
const snapshot = (book: Book): string => JSON.stringify(kinds.map((kind) => book[kind]));

test("deleting an account takes what can't be without it, and clears what only pointed at it", async () => {
  const { book, ids } = await economy();
  const before = book();
  const step = removing(before, [of(before, "account", ids.checking)]);
  const removed = (kind: Kind) => step.removed.filter((row) => row.type === kind).length;
  // Its balances, every transfer from or to it with their ends, and the option it pays for.
  assert.equal(removed("account"), 1);
  assert.equal(removed("balance"), 2);
  assert.equal(removed("transfer"), 3);
  assert.equal(removed("transferEnd"), 3);
  assert.equal(removed("option"), 1);
  assert.equal(step.removed.length, 10);
  // The salary, the bill account, the payout and the Cash Account stay, without it.
  assert.deepEqual(
    step.changed.map((c) => [c.row.type, c.fields]).sort(),
    [
      ["account", { payoutTo: null }],
      ["billAccount", { from: null }],
      ["salary", { to: null }],
      ["shareChange", { cash: null }],
    ],
  );
  assert.equal(alsoRemoved(step, [of(before, "account", ids.checking)]), "2 balances, 3 transfers, 3 ends of transfers and 1 option");
});

test("deleting a salary, a bill account, a type and a category", async () => {
  const { book, ids } = await economy();
  const b = book();
  const salary = removing(b, [of(b, "salary", ids.salary)]);
  assert.deepEqual(salary.removed.map((r) => r.type).sort(), ["fullLeave", "partialLeave", "salary", "salaryAdjustment", "salaryAmount", "salaryAmount", "salaryEnd"]);
  assert.deepEqual(salary.changed, []);
  const bills = removing(b, [of(b, "billAccount", ids.bills)]);
  assert.deepEqual(bills.removed.map((r) => r.type).sort(), ["bill", "billAccount", "billAmount", "billEnd"]);
  // An Account Type and a category only lose their references, as in pefigo.
  const type = removing(b, [of(b, "accountType", ids.type)]);
  assert.equal(type.removed.length, 1);
  assert.deepEqual(type.changed.map((c) => [of(b, "account", c.row.id).name, c.fields]).sort(), [["Checking", { accountType: null }], ["Savings", { accountType: null }]]);
  const category = removing(b, [of(b, "category", ids.category)]);
  assert.equal(category.removed.length, 1);
  assert.deepEqual(category.changed.map((c) => c.row.type).sort(), ["account", "bill", "salary", "transfer"]);
  assert.equal(alsoRemoved(category, category.removed), "");
});

test("deleting an Event takes its entries, and what goes with its accounts", async () => {
  const { book, ids } = await economy();
  const b = book();
  const step = removing(b, [of(b, "event", ids.event)]);
  const names = step.removed.map((r) => ("name" in r ? `${r.type} ${r.name}` : r.type)).sort();
  assert.deepEqual(names, [
    "account Mortgage",
    "event Apartment",
    "growth",
    "transfer Deposit",
    "transfer Interest",
    // The end of Rent that the Event adds, and both ends of Interest, one of them in another Event.
    "transferEnd",
    "transferEnd",
    "transferEnd",
  ]);
  assert.deepEqual(step.changed, []);
});

test("a deletion is one batch, and undoing it brings everything back as it was", async () => {
  const { store, book, ids, sync, server } = await economy();
  await sync();
  const before = book();
  const said: { text: string; undo: () => void }[] = [];
  const app = { store, toast: (t: { text: string; action?: { run: () => void } | undefined }) => void said.push({ text: t.text, undo: t.action!.run }) };
  const versions = store.version;
  deleteWithUndo(app, before, of(before, "account", ids.checking), "Checking");
  assert.equal(store.version, versions + 1, "one render");
  assert.equal(said[0]!.text, "Checking is deleted, with 2 balances, 3 transfers, 3 ends of transfers and 1 option");
  const after = book();
  assert.equal(after.account.length, 3);
  assert.equal(after.balance.length, 1);
  assert.equal(after.transfer.length, 1);
  assert.equal(of(after, "salary", ids.salary).to, null);
  assert.equal(of(after, "account", ids.savings).payoutTo, null);
  assert.equal(of(after, "billAccount", ids.bills).from, null);
  await sync();
  assert.equal(server.rejected.length, 0);
  assert.equal(server.fields(ids.checking)!["deleted"], true);

  said[0]!.undo();
  assert.equal(snapshot(book()), snapshot(before));
  await sync();
  assert.equal(server.rejected.length, 0);
  assert.equal(server.fields(ids.checking)!["deleted"], false);
  assert.equal(server.fields(ids.salary)!["to"], ids.checking);
});

test("undoing leaves alone what was changed again meanwhile", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  const step = removing(before, [of(before, "account", ids.checking)]);
  make(store, step);
  // The salary got another account while the message was still showing.
  store.update(of(book(), "salary", ids.salary), { to: ids.savings });
  unmake(store, step);
  const after = book();
  assert.equal(of(after, "salary", ids.salary).to, ids.savings);
  assert.equal(of(after, "billAccount", ids.bills).from, ids.checking);
  assert.deepEqual(counts(after), counts(before));
});

test("a Startup Share account becomes an ordinary one without its rounds, share changes and options, and one Undo brings all of it back", async () => {
  const { store, book, ids, sync, server } = await economy();
  store.update(of(book(), "account", ids.shares), { taxRate: 0.3, valuationDiscount: 0.4 });
  // One more round, and what another account has, which stays.
  store.create("round", book().economy.id, { account: ids.shares, date: "2026-09-01", valuation: 2e7, shares: 1e6 });
  const others = store.create("account", book().economy.id, { name: "Other shares", startup: true });
  store.create("round", book().economy.id, { account: others, date: "2026-06-01", valuation: 5e6, shares: 1e5 });
  await sync();
  const before = book();
  const step = toOrdinary(before, of(before, "account", ids.shares));
  assert.equal(alsoRemoved(step, []), "2 investment rounds, 1 share change and 1 option");
  assert.deepEqual(step.changed.map((c) => [c.row.id, c.fields]), [[ids.shares, { startup: false, taxRate: null, valuationDiscount: null }]]);

  const said: { text: string; undo: () => void }[] = [];
  const app = { store, toast: (t: { text: string; action?: { run: () => void } | undefined }) => void said.push({ text: t.text, undo: t.action!.run }) };
  const versions = store.version;
  makeWithUndo(app, step, "Shares holds money now");
  assert.equal(store.version, versions + 1, "one change");
  const after = book();
  const shares = of(after, "account", ids.shares);
  assert.deepEqual([shares.startup, shares.taxRate, shares.valuationDiscount], [false, null, null]);
  assert.deepEqual([after.round.length, after.shareChange.length, after.option.length], [1, 0, 0]);
  assert.equal(after.round[0]!.account, others);
  // Nothing else is touched: the account that paid for the shares, and every other row.
  assert.equal(after.account.length, before.account.length);
  assert.equal(after.balance.length, before.balance.length);
  await sync();
  assert.equal(server.rejected.length, 0);

  said[0]!.undo();
  assert.equal(snapshot(book()), snapshot(before));
  await sync();
  assert.equal(server.rejected.length, 0);
  assert.equal(server.fields(ids.shares)!["taxRate"], 0.3);

  // One without any of them only changes: there is nothing to ask about. One that holds money already has nothing to change.
  const none = toOrdinary({ ...before, round: [] }, of(before, "account", others));
  assert.equal(alsoRemoved(none, []), "");
  assert.deepEqual(none.changed.map((c) => c.fields), [{ startup: false }]);
  assert.deepEqual(toOrdinary(before, of(before, "account", ids.checking)), { removed: [], changed: [] });
});

// ---- Events -----------------------------------------------------------------------

test("a pattern that is one date", () => {
  assert.equal(oneDate("1970-01-21"), 20);
  assert.equal(oneDate("2027-02-30"), undefined);
  assert.equal(oneDate("*-01-01"), undefined);
  assert.equal(oneDate(""), undefined);
});

const apartment = { id: "event-apartment", date: "2027-03-01" };
const child = { id: "event-child", date: "2028-06-15" };
const row = <K extends Kind>(type: K, fields: Partial<Row<K>>): Row<Kind> => ({ ...defaults[type], id: "row-1", type, scope: "s", ...fields }) as unknown as Row<Kind>;

test("joining an Event keeps the days, as days after its date", () => {
  assert.deepEqual(movedDates(row("growth", { start: "2027-03-21", end: "2028-03-01" }), undefined, apartment), {
    event: apartment.id,
    start: "",
    startOffset: 20,
    end: "",
    endOffset: 366,
  });
  assert.deepEqual(movedDates(row("transferEnd", { date: "2027-02-24" }), undefined, apartment), { event: apartment.id, date: "", offset: -5 });
  // No end stays none. A first day that isn't given, or is 1970-01-01, becomes the Event's date, as in pefigo.
  assert.deepEqual(movedDates(row("growth", { start: "" }), undefined, apartment), { event: apartment.id, start: "", startOffset: 0, end: "", endOffset: null });
  assert.deepEqual(movedDates(row("salaryAmount", { start: "1970-01-01" }), undefined, apartment), { event: apartment.id, start: "", startOffset: 0 });
  assert.deepEqual(movedDates(row("account", {}), undefined, apartment), { event: apartment.id });
  assert.throws(() => movedDates(row("balance", {}), undefined, apartment), /can't be in an Event/);
});

test("leaving an Event keeps the days, as dates", () => {
  assert.deepEqual(movedDates(row("growth", { startOffset: 20, endOffset: 366, event: apartment.id }), apartment, undefined), {
    event: null,
    start: "2027-03-21",
    startOffset: null,
    end: "2028-03-01",
    endOffset: null,
  });
  assert.deepEqual(movedDates(row("round", { offset: -5, event: apartment.id }), apartment, undefined), { event: null, date: "2027-02-24", offset: null });
  assert.deepEqual(movedDates(row("billAmount", { startOffset: 0, endOffset: null, event: apartment.id }), apartment, undefined), {
    event: null,
    start: "2027-03-01",
    startOffset: null,
    end: "",
    endOffset: null,
  });
});

test("going from one Event to another keeps the days too", () => {
  const moved = movedDates(row("partialLeave", { startOffset: 20, endOffset: 50, event: apartment.id }), apartment, child);
  // 15 June 2028 is 472 days after 1 March 2027.
  assert.deepEqual(moved, { event: child.id, start: "", startOffset: 20 - 472, end: "", endOffset: 50 - 472 });
});

test("something that happens once goes between a date and days after the Event", () => {
  assert.deepEqual(movedDates(row("transfer", { recurrence: "2027-03-21", start: "2027-03-21" }), undefined, apartment), {
    event: apartment.id,
    start: "",
    startOffset: 20,
    recurrence: "",
    onceOffset: 20,
  });
  assert.deepEqual(movedDates(row("transfer", { recurrence: "", onceOffset: 20, startOffset: 0, event: apartment.id }), apartment, undefined), {
    event: null,
    start: "2027-03-01",
    startOffset: null,
    recurrence: "2027-03-21",
    onceOffset: null,
  });
  assert.deepEqual(movedDates(row("salary", { recurrence: "", onceOffset: 20, event: apartment.id }), apartment, child), { event: child.id, recurrence: "", onceOffset: 20 - 472 });
  // What repeats is the same everywhere.
  assert.deepEqual(movedDates(row("salary", { recurrence: "*-*-25" }), undefined, apartment), { event: apartment.id });
  assert.deepEqual(movedDates(row("salary", { recurrence: "*-*-25", event: apartment.id }), apartment, undefined), { event: null });
});

test("a transfer, a salary and a bill bring along their parts that were where they were", async () => {
  const { store, book, ids } = await economy();
  let b = book();
  const child = of(b, "event", ids.other);
  // Interest is in Apartment with one end there and one in Child: only the first follows it out.
  const out = moving(b, of(b, "transfer", ids.interest), undefined);
  assert.deepEqual(out.changed.map((c) => [c.row.type, c.fields]), [
    ["transfer", { event: null, start: "2027-03-31", startOffset: null }],
    ["transferEnd", { event: null, date: "2037-02-26", offset: null }],
  ]);
  // The salary is in no Event. Its parts in none join Child with it, and those already in Child stay as they are.
  const joins = moving(b, of(b, "salary", ids.salary), child);
  assert.deepEqual(joins.changed.map((c) => c.row.type).sort(), ["salary", "salaryAdjustment", "salaryAmount", "salaryEnd"]);
  const amount = joins.changed.find((c) => c.row.type === "salaryAmount")!;
  assert.deepEqual(amount.fields, { event: child.id, start: "", startOffset: -896 }); // 1 January 2026 is 896 days before 15 June 2028

  make(store, joins);
  b = book();
  assert.equal(of(b, "salary", ids.salary).event, child.id);
  assert.equal(b.salaryAmount.filter((a) => a.event === child.id).length, 2);
  unmake(store, joins);
  b = book();
  assert.equal(of(b, "salary", ids.salary).event, null);
  assert.equal(b.salaryAmount.filter((a) => a.event === child.id).length, 1);
  assert.equal(b.salaryAmount.find((a) => a.event === null)!.start, "2026-01-01");

  // Moving to where it is changes nothing.
  assert.deepEqual(moving(b, of(b, "transfer", ids.interest), of(b, "event", ids.event)).changed, []);
});

test("an Event can be deleted with its entries kept, in the Baseline, and that undone", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  const step = dissolving(before, of(before, "event", ids.event));
  assert.deepEqual(step.removed.map((r) => r.id), [ids.event]);
  const said: { text: string; undo: () => void }[] = [];
  makeWithUndo({ store, toast: (t) => void said.push({ text: t.text, undo: t.action!.run }) }, step, "Apartment is deleted, and what was in it is kept");
  const after = book();
  assert.equal(after.event.length, 1);
  assert.deepEqual(counts({ ...after, event: before.event }), counts(before), "nothing else is gone");
  assert.equal(kinds.flatMap((kind) => after[kind] as Row<Kind>[]).filter((r) => "event" in r && r.event === ids.event).length, 0);
  const deposit = of(after, "transfer", ids.deposit);
  assert.deepEqual([deposit.recurrence, deposit.onceOffset, deposit.start, deposit.startOffset], ["2027-03-21", null, "2027-03-01", null]);
  const growth = after.growth.find((g) => g.account === ids.mortgage)!;
  assert.deepEqual([growth.start, growth.end, growth.startOffset, growth.endOffset], ["2027-03-01", "2037-02-26", null, null]);
  said[0]!.undo();
  assert.equal(snapshot(book()), snapshot(before));
});

