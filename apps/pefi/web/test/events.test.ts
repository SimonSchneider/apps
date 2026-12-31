// An Event's page: what it lists for each kind of entry, the dates that come
// out of the days after the Event's date, and what moving the Event, taking an
// entry out, and deleting the Event both ways do, and undo.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "platform/sync/store.ts";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { household } from "../src/calc/plans/index.ts";
import { kinds, readBook, type Book, type Kind } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { dateError, nameError } from "../src/screens/future/events/checks.ts";
import { datesIn, daysSaid, entriesIn, entryKinds, eventDay, glance, groupsOf, kindSaid, labels, offsetSaid } from "../src/screens/future/events/entries.ts";
import { deleting, keeping, keepingRefusal, movingTo, refusal, takingOut } from "../src/screens/future/events/steps.ts";
import { askedWith, differenceOf, endOf } from "../src/screens/future/events/would.ts";
import { alsoRemoved, eventDates, make, unmake } from "../src/ui/edit.ts";
import { bookOf, cases, givenOf } from "./calc-cases-read.ts";
import { device, FakeServer } from "./fake.ts";

/** A made-up economy with an Event that has one of every kind of entry, and another Event that adds to it. */
async function economy() {
  const server = new FakeServer();
  const d = await device(server);
  const { store } = d;
  const id = createEconomy(store, "Home");
  const ids = store.batch(() => {
    const add = <K extends Kind>(kind: K, fields: Partial<Row<K>>) => store.create(kind, id, fields as never);
    const event = add("event", { name: "Apartment", date: "2028-03-01" });
    const maybe = add("event", { name: "Move abroad", date: "2029-01-01", unplanned: true });
    const checking = add("account", { name: "Checking" });
    const mortgage = add("account", { name: "Mortgage", event });
    const flat = add("account", { name: "Flat", event });
    const startup = add("account", { name: "Acme shares", startup: true });
    add("balance", { account: checking, date: "2026-12-31", amount: "50000" });
    add("balance", { account: mortgage, date: "2026-12-31", amount: "-2000000" });
    const growth = add("growth", { account: flat, model: "lognormal", rate: "normal(0.07,0.015)", volatility: "0.16", startOffset: 0, endOffset: 20, event });
    const rate = add("growth", { account: checking, model: "fixed", rate: "0.02", startOffset: -5, event });
    const deposit = add("transfer", { name: "Deposit", from: checking, to: flat, amount: "500000", onceOffset: 20, startOffset: 20, event });
    const interest = add("transfer", { name: "Interest", from: checking, to: mortgage, amount: "6500", recurrence: "*-*/3-01", startOffset: 31, event });
    const interestEnd = add("transferEnd", { transfer: interest, offset: 3650, event });
    const rent = add("transfer", { name: "Rent", from: checking, amount: "9000", recurrence: "*-*-25", start: "2025-01-01" });
    const rentEnd = add("transferEnd", { transfer: rent, offset: 0, event });
    const abroadEnd = add("transferEnd", { transfer: interest, offset: 20, event: maybe });
    const job = add("salary", { name: "New job", to: checking, recurrence: "*-*-25", event });
    const jobAmount = add("salaryAmount", { salary: job, amount: "52000", startOffset: 0, event });
    const acme = add("salary", { name: "Acme", to: checking, recurrence: "*-*-25" });
    add("salaryAmount", { salary: acme, amount: "45000", start: "2025-01-01" });
    const raise = add("salaryAmount", { salary: acme, amount: "47000", startOffset: 10, event });
    const adjustment = add("salaryAdjustment", { salary: acme, startOffset: 0, vacationDays: 30, event });
    const partial = add("partialLeave", { salary: acme, startOffset: 30, endOffset: 200, sjukDays: 40, event });
    const full = add("fullLeave", { salary: acme, startOffset: 200, endOffset: 380, sjukDaysPerWeek: 5, event });
    const acmeEnd = add("salaryEnd", { salary: acme, offset: -1, event });
    const home = add("billAccount", { name: "Home", from: checking, recurrence: "*-*-27" });
    const fee = add("bill", { name: "Fee", billAccount: home, event });
    const feeAmount = add("billAmount", { bill: fee, amount: "4200", period: "monthly", startOffset: 0, endOffset: 365, event });
    const power = add("bill", { name: "Power", billAccount: home });
    const powerEnd = add("billEnd", { bill: power, offset: 0, event });
    const round = add("round", { account: startup, offset: 100, valuation: 1e7, shares: 1e6, investment: 1e6, savedAt: 1000, event });
    const change = add("shareChange", { account: startup, offset: 101, shares: -50, price: 600, cash: checking, event });
    add("option", { account: startup, source: checking, shares: 10, strike: 5, granted: "2026-01-01", end: "2030-01-01" });
    return { event, maybe, checking, mortgage, flat, startup, growth, rate, deposit, interest, interestEnd, rent, rentEnd, abroadEnd, job, jobAmount, acme, raise, adjustment, partial, full, acmeEnd, home, fee, feeAmount, power, powerEnd, round, change };
  });
  const book = (): Book => readBook(store, id)!;
  return { ...d, id, ids, book };
}

const of = <K extends Kind>(book: Book, kind: K, id: string): Row<K> => (book[kind] as unknown as Row<K>[]).find((row) => row.id === id)!;
const snapshot = (book: Book): string => JSON.stringify(kinds.map((kind) => book[kind]));
const at = (offset: number) => ({ day: dayOf("2028-03-01") + offset, offset });

test("the kinds of entry are pefigo's fifteen, and each has its dates in the kit's table", () => {
  assert.deepEqual(entryKinds, Object.keys(eventDates));
  assert.equal(entryKinds.length, 15);
  // pefigo's EventEntryKind.Label, in its order.
  assert.deepEqual(Object.values(labels), [
    "Account",
    "Growth model",
    "Transfer Template",
    "Transfer Template end",
    "Salary",
    "Salary Amount",
    "Salary adjustment",
    "Partial parental leave",
    "Full parental leave",
    "Salary end",
    "Bill",
    "Bill Amount",
    "Bill end",
    "Investment round",
    "Share change",
  ]);
});

test("an Event's page lists what is in it by kind, each on the days it comes out at", async () => {
  const { book, ids } = await economy();
  const b = book();
  const event = of(b, "event", ids.event);
  const groups = groupsOf(b, event);
  assert.deepEqual(
    groups.map((g) => g.title),
    ["Accounts", "Growth models", "Transfers", "Salaries", "Bills", "Startup shares"],
  );
  const listed = Object.fromEntries(groups.map((g) => [g.id, g.entries.map((e) => [e.label, e.name, e.start ?? null, e.end ?? null])]));
  // Accounts by name. They have no dates.
  assert.deepEqual(listed["accounts"], [
    ["Account", "Flat", null, null],
    ["Account", "Mortgage", null, null],
  ]);
  // By first day: one before the Event's date, and one on it that ends 20 days later.
  assert.deepEqual(listed["growth"], [
    ["Growth model", "Checking", at(-5), null],
    ["Growth model", "Flat", at(0), at(20)],
  ]);
  // The End of Rent, which is outside the Event, the single transfer on its day, the recurring one from its start, and its End.
  assert.deepEqual(listed["transfers"], [
    ["Transfer Template end", "Rent", at(0), null],
    ["Transfer Template", "Deposit", at(20), null],
    ["Transfer Template", "Interest", at(31), null],
    ["Transfer Template end", "Interest", at(3650), null],
  ]);
  // pefigo's order: by first day, where a Salary's none counts as day 0, then by kind, then by name.
  assert.deepEqual(listed["salaries"], [
    ["Salary", "New job", null, null],
    ["Salary end", "Acme", at(-1), null],
    ["Salary Amount", "New job", at(0), null],
    ["Salary adjustment", "Acme", at(0), null],
    ["Salary Amount", "Acme", at(10), null],
    ["Partial parental leave", "Acme", at(30), at(200)],
    ["Full parental leave", "Acme", at(200), at(380)],
  ]);
  assert.deepEqual(listed["bills"], [
    ["Bill", "Fee", null, null],
    ["Bill Amount", "Fee", at(0), at(365)],
    ["Bill end", "Power", at(0), null],
  ]);
  assert.deepEqual(listed["shares"], [
    ["Investment round", "Acme shares", at(100), null],
    ["Share change", "Acme shares", at(101), null],
  ]);
  // The dates are the Event's date and the days after it, and nothing else.
  const entries = entriesIn(b, event);
  assert.equal(entries.length, 20);
  for (const e of entries) for (const placed of [e.start, e.end]) if (placed) assert.equal(placed.day - placed.offset, eventDay(event));
  assert.equal(dateOf(at(31).day), "2028-04-01");
  assert.equal(dateOf(at(-5).day), "2028-02-25");
});

test("each entry leads to the page it is edited on, and says what it is", async () => {
  const { book, ids } = await economy();
  const b = book();
  const entries = entriesIn(b, of(b, "event", ids.event));
  const entry = (id: string) => entries.find((e) => e.row.id === id)!;
  assert.equal(entry(ids.flat).href, `/balances/accounts/${ids.flat}`);
  assert.equal(entry(ids.growth).href, `/balances/accounts/${ids.flat}`);
  assert.equal(entry(ids.deposit).href, `/money/transfers/${ids.deposit}`);
  assert.equal(entry(ids.rentEnd).href, `/money/transfers/${ids.rent}`);
  assert.equal(entry(ids.job).href, `/money/salaries/${ids.job}`);
  for (const part of [ids.raise, ids.adjustment, ids.partial, ids.full, ids.acmeEnd]) assert.equal(entry(part).href, `/money/salaries/${ids.acme}`);
  assert.equal(entry(ids.fee).href, `/money/bills/item/${ids.fee}`);
  assert.equal(entry(ids.feeAmount).href, `/money/bills/item/${ids.fee}`);
  assert.equal(entry(ids.powerEnd).href, `/money/bills/item/${ids.power}`);
  assert.equal(entry(ids.round).href, `/balances/accounts/${ids.startup}`);
  assert.equal(entry(ids.change).href, `/balances/accounts/${ids.startup}`);

  // A part of something that is elsewhere is shown as what it is.
  assert.equal(kindSaid(entry(ids.rentEnd)), "Transfer Template end, of one in the Baseline");
  assert.equal(kindSaid(entry(ids.interestEnd)), "Transfer Template end");
  assert.equal(kindSaid(entry(ids.raise)), "Salary Amount, of one in the Baseline");
  assert.equal(kindSaid(entry(ids.jobAmount)), "Salary Amount");
  assert.equal(kindSaid(entry(ids.rate)), "Growth model, Fixed 2\u00a0%, of one in the Baseline");
  assert.equal(kindSaid(entry(ids.growth)), "Growth model, Lognormal about 7\u00a0%");
  assert.equal(kindSaid(entry(ids.interest)), "Transfer Template, Every 3rd month on the 1st");
  assert.equal(kindSaid(entry(ids.deposit)), "Transfer Template, Once");
  const maybe = entriesIn(b, of(b, "event", ids.maybe));
  assert.deepEqual(maybe.map(kindSaid), ["Transfer Template end, of one in Apartment"]);

  assert.equal(daysSaid(entry(ids.flat)), undefined);
  assert.equal(daysSaid(entry(ids.deposit)), "On 21\u00a0Mar\u00a02028 (+20\u00a0days)");
  assert.equal(daysSaid(entry(ids.interest)), "From 1\u00a0Apr\u00a02028 (+31\u00a0days)");
  assert.equal(daysSaid(entry(ids.acmeEnd)), "Ends on 29\u00a0Feb\u00a02028 (\u22121\u00a0day)");
  assert.equal(daysSaid(entry(ids.partial)), "31\u00a0Mar\u00a02028 (+30\u00a0days) to 17\u00a0Sep\u00a02028 (+200\u00a0days)");
  assert.equal(daysSaid(entry(ids.round)), "On 9\u00a0Jun\u00a02028 (+100\u00a0days)");

  // An End leaves its Event on its own page only, as in pefigo.
  assert.deepEqual(
    entries.filter((e) => !e.removable).map((e) => e.kind),
    ["transferEnd", "transferEnd", "salaryEnd", "billEnd"],
  );
  assert.equal(glance(entries), "2 accounts, 2 growth models, 2 transfers, 2 ends of transfers, 1 salary, 2 salary amounts, 1 salary adjustment, 1 partial parental leave, 1 full parental leave, 1 end of a salary, 1 bill, 1 bill amount, 1 end of a bill, 1 investment round and 1 share change");
  assert.equal(glance([]), "");
  assert.deepEqual(datesIn(entries), { dates: 20, entries: 16 });
});

test("how a date of an entry is said", () => {
  assert.equal(offsetSaid(31), "+31\u00a0days");
  assert.equal(offsetSaid(1), "+1\u00a0day");
  assert.equal(offsetSaid(0), "+0\u00a0days");
  assert.equal(offsetSaid(-1), "\u22121\u00a0day");
  assert.equal(offsetSaid(-5), "\u22125\u00a0days");
});

test("moving an Event is one change, and every date in it moves by as much", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  const event = of(before, "event", ids.event);
  const was = entriesIn(before, event);
  const step = movingTo(event, "2028-05-15");
  assert.deepEqual(step.removed, []);
  assert.deepEqual(
    step.changed.map((c) => [c.row.id, c.fields]),
    [[ids.event, { date: "2028-05-15" }]],
  );
  make(store, step);
  const after = book();
  const now = entriesIn(after, of(after, "event", ids.event));
  const moved = dayOf("2028-05-15") - dayOf("2028-03-01");
  assert.equal(moved, 75);
  for (const [i, entry] of now.entries()) {
    assert.equal(entry.row.id, was[i]!.row.id);
    // The days after the Event are what is stored, and they are as they were.
    assert.equal(entry.start?.offset, was[i]!.start?.offset);
    assert.equal(entry.end?.offset, was[i]!.end?.offset);
    if (entry.start) assert.equal(entry.start.day, was[i]!.start!.day + moved);
    if (entry.end) assert.equal(entry.end.day, was[i]!.end!.day + moved);
  }
  // Nothing but the Event was written.
  for (const kind of kinds) if (kind !== "event") assert.deepEqual(after[kind], before[kind], kind);
  unmake(store, step);
  assert.equal(snapshot(book()), snapshot(before));
});

test("taking an entry out keeps its days, brings its own parts along, and is undone as one", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  // A transfer goes to the Baseline with its End in the same Event. Its End in another Event stays there.
  const step = takingOut(before, of(before, "transfer", ids.interest), undefined, 5000);
  assert.deepEqual(
    step.changed.map((c) => [c.row.type, c.fields]),
    [
      ["transfer", { event: null, start: "2028-04-01", startOffset: null }],
      ["transferEnd", { event: null, date: "2038-02-27", offset: null }],
    ],
  );
  make(store, step);
  let now = book();
  assert.equal(of(now, "transferEnd", ids.abroadEnd).event, ids.maybe);
  assert.equal(entriesIn(now, of(now, "event", ids.event)).some((e) => e.row.id === ids.interest || e.row.id === ids.interestEnd), false);
  unmake(store, step);
  assert.equal(snapshot(book()), snapshot(before));

  // To another Event: the days it applies on stay, as days after that Event's date.
  const to = of(before, "event", ids.maybe);
  const single = takingOut(before, of(before, "transfer", ids.deposit), to, 5000);
  const between = dayOf("2028-03-21") - dayOf("2029-01-01");
  assert.deepEqual(
    single.changed.map((c) => c.fields),
    [{ event: ids.maybe, startOffset: between, onceOffset: between }],
  );
  make(store, single);
  now = book();
  const there = entriesIn(now, of(now, "event", ids.maybe)).find((e) => e.row.id === ids.deposit)!;
  assert.equal(dateOf(there.start!.day), "2028-03-21");
  unmake(store, single);
  assert.equal(snapshot(book()), snapshot(before));

  // A Salary brings its amount of the same Event. A Salary Amount alone leaves its Salary where it is.
  const salary = takingOut(before, of(before, "salary", ids.job), undefined, 5000);
  assert.deepEqual(salary.changed.map((c) => c.row.type).sort(), ["salary", "salaryAmount"]);
  const amount = takingOut(before, of(before, "salaryAmount", ids.raise), undefined, 5000);
  assert.deepEqual(
    amount.changed.map((c) => [c.row.type, c.fields]),
    [["salaryAmount", { event: null, start: "2028-03-11", startOffset: null }]],
  );
  // An account has no dates: it only leaves.
  assert.deepEqual(
    takingOut(before, of(before, "account", ids.flat), undefined, 5000).changed.map((c) => c.fields),
    [{ event: null }],
  );
});

test("a round that leaves its Event counts as saved then, and an End and a clashing share change stay", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  const round = takingOut(before, of(before, "round", ids.round), undefined, 7777);
  assert.deepEqual(
    round.changed.map((c) => c.fields),
    [{ event: null, date: "2028-06-09", offset: null, savedAt: 7777 }],
  );
  // Nothing else is stamped.
  assert.equal("savedAt" in takingOut(before, of(before, "shareChange", ids.change), undefined, 7777).changed[0]!.fields, false);

  assert.equal(refusal(before, of(before, "transferEnd", ids.rentEnd), undefined), "An End is changed on the page of what it ends.");
  assert.equal(refusal(before, of(before, "salaryEnd", ids.acmeEnd), undefined), "An End is changed on the page of what it ends.");
  assert.equal(refusal(before, of(before, "billEnd", ids.powerEnd), of(before, "event", ids.maybe)), "An End is changed on the page of what it ends.");
  assert.equal(refusal(before, of(before, "transfer", ids.deposit), undefined), undefined);
  assert.equal(refusal(before, of(before, "shareChange", ids.change), undefined), undefined);

  // pefigo keeps one share change per account and stored day: one on the day this one would come to is in the way.
  store.create("shareChange", before.economy.id, { account: ids.startup, date: "2028-06-10", shares: 5, price: 50 });
  const clashing = book();
  assert.match(refusal(clashing, of(clashing, "shareChange", ids.change), undefined)!, /already has a share change on that day/);
  assert.match(keepingRefusal(clashing, of(clashing, "event", ids.event))!, /pefigo keeps one a day/);
  assert.equal(keepingRefusal(before, of(before, "event", ids.event)), undefined);
});

test("an Event is deleted with what is in it, or without, and one Undo brings back either", async () => {
  const { store, book, ids } = await economy();
  const before = book();
  const event = of(before, "event", ids.event);

  // With what is in it: its entries, and with its accounts what can't be without them, as pefigo's database did.
  const gone = deleting(before, event);
  assert.equal(alsoRemoved(gone, [event]), "2 accounts, 1 balance, 2 growth models, 2 transfers, 3 ends of transfers, 1 salary, 2 salary amounts, 1 salary adjustment, 1 partial parental leave, 1 full parental leave, 1 end of a salary, 1 bill, 1 bill amount, 1 end of a bill, 1 investment round and 1 share change");
  make(store, gone);
  let now = book();
  assert.equal(now.event.length, 1);
  assert.deepEqual(now.account.map((a) => a.name).sort(), ["Acme shares", "Checking"]);
  // The End in the other Event went with the transfer it ended, and what was outside stays.
  assert.equal(now.transferEnd.length, 0);
  assert.deepEqual(now.transfer.map((t) => t.name), ["Rent"]);
  assert.deepEqual(now.salary.map((s) => s.name), ["Acme"]);
  unmake(store, gone);
  assert.equal(snapshot(book()), snapshot(before));

  // Keeping what is in it: every entry joins the Baseline on the days it applied on.
  const was = new Map(entriesIn(before, event).map((e) => [e.row.id, e]));
  const kept = keeping(before, event, 9000);
  assert.deepEqual(kept.removed.map((r) => r.id), [ids.event]);
  assert.equal(kept.changed.length, 20);
  make(store, kept);
  now = book();
  assert.equal(now.event.length, 1);
  for (const kind of entryKinds) {
    assert.equal(now[kind].length, before[kind].length, kind);
    for (const row of now[kind] as Row<Kind>[]) {
      const entry = was.get(row.id);
      if (!entry) continue;
      const fields = row as unknown as Record<string, unknown>;
      assert.equal(fields["event"], null, kind);
      const dates = eventDates[kind]!;
      if (dates.first) {
        assert.equal(fields[dates.first[0]], dateOf(entry.start!.day), `${kind} ${dates.first[0]}`);
        assert.equal(fields[dates.first[1]], null);
      }
      if (dates.end) assert.equal(fields[dates.end[0]], entry.end ? dateOf(entry.end.day) : "", `${kind} ${dates.end[0]}`);
    }
  }
  // The single transfer is on its date, and the round counts as saved now.
  assert.equal(of(now, "transfer", ids.deposit).recurrence, "2028-03-21");
  assert.equal(of(now, "transfer", ids.deposit).onceOffset, null);
  assert.equal(of(now, "round", ids.round).savedAt, 9000);
  unmake(store, kept);
  assert.equal(snapshot(book()), snapshot(before));
});

test("an Event needs a name and a date", () => {
  assert.equal(nameError("Apartment"), undefined);
  assert.equal(nameError(""), "It needs a name.");
  assert.equal(nameError("  "), "It needs a name.");
  assert.equal(dateError("2028-03-01"), undefined);
  assert.equal(dateError(""), "An Event needs a date.");
  // Day 0 is how pefigo stores no date.
  assert.equal(dateError("1970-01-01"), "An Event needs a date.");
  assert.equal(dateError("1969-12-31"), undefined);
});

test("the days of every entry are those the plans place it at, in every reference case", () => {
  let [count, events, dated] = [0, 0, 0];
  for (const c of cases()) {
    const book = bookOf(c);
    if (book.event.length === 0) continue;
    count++;
    // Every Event at its own date, planned or not: what pefigo's Events page lists.
    let own;
    try {
      own = household(book, givenOf(c, book)).ownDates();
    } catch {
      continue;
    }
    const days = new Map<string, { start?: number; end?: number | null }>();
    for (const g of own.growths) days.set(g.id, { start: g.start, end: g.end });
    for (const t of [...own.templates, ...own.leftOutTemplates]) days.set(t.id, { start: t.start });
    for (const s of own.salaries) {
      for (const a of s.amounts) days.set(a.id, { start: a.start });
      for (const a of s.adjustments) days.set(a.id, { start: a.from });
      for (const l of [...s.partialLeaves, ...s.fullLeaves]) days.set(l.id, { start: l.start, end: l.end });
      for (const e of s.ends) days.set(e.id, { start: e.day });
    }
    for (const b of own.bills) {
      for (const a of b.amounts) days.set(a.id, { start: a.start, end: a.end });
      for (const e of b.ends) days.set(e.id, { start: e.day });
    }
    for (const s of own.startups.values()) {
      for (const r of s.rounds) days.set(r.id, { start: r.day });
      for (const ch of s.changes) days.set(ch.id, { start: ch.day });
    }
    for (const event of book.event) {
      events++;
      for (const entry of entriesIn(book, event)) {
        const placed = days.get(entry.row.id);
        if (!placed || !entry.start) continue;
        assert.equal(entry.start.day, placed.start, `${c.name}: ${entry.label} ${entry.name}`);
        if (placed.end !== undefined) assert.equal(entry.end?.day ?? null, placed.end, `${c.name}: end of ${entry.label} ${entry.name}`);
        dated++;
      }
    }
  }
  assert.ok(count > 50 && dated > 200, `${count} cases with Events, ${events} Events, ${dated} dated entries`);
  console.log(`${count} cases with Events, ${events} Events, ${dated} dated entries compared`);
});

test("what an unplanned Event would do is how the forecast ends with it and without", () => {
  // The same question with the Event planned on its date, next to whatever else it places.
  const asked = { params: { through: "2052-01-01", events: { other: null } }, band: 0.8 };
  assert.deepEqual(askedWith(asked as never, "apartment", "2028-03-01"), { params: { through: "2052-01-01", events: { other: null, apartment: "2028-03-01" } }, band: 0.8 });
  assert.deepEqual(asked.params.events, { other: null });

  const points = (worth: number[], more: object = {}) => ({ days: [100, 200, 300], series: [], sum: { id: "sum", mean: Float64Array.from(worth), quantiles: [] }, reported: 3, samples: 10, of: 10, done: true, ...more });
  // The expected Net Worth on the last day that has its numbers.
  assert.deepEqual(endOf(points([1, 2, 3])), { day: 300, worth: 3 });
  // Nothing until the forecast is finished, and nothing without the sum.
  assert.equal(endOf(points([1, 2, 3], { done: false })), undefined);
  assert.equal(endOf(points([1, 2, 3], { sum: undefined })), undefined);
  assert.equal(endOf(points([], { reported: 0 })), undefined);
  assert.equal(endOf(undefined), undefined);

  assert.deepEqual(differenceOf(points([1, 2, 1000]), points([1, 2, 400])), { day: 300, without: 1000, with: 400, more: -600 });
  assert.equal(differenceOf(points([1, 2, 1000]), undefined), undefined);
  assert.equal(differenceOf(points([1, 2, 1000]), points([1, 2, 400], { done: false })), undefined);
  // Two that end on different days aren't of the same question.
  assert.equal(differenceOf(points([1, 2, 1000]), points([1, 2, 400], { days: [100, 200, 301] })), undefined);
});
