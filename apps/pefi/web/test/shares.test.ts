// A Startup Share account's rounds, share changes and options: pefigo's
// checks, its order, what a round comes to, and the steps from the price of a
// share to the account's balance.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../src/calc/day.ts";
import { afterRound, givenOf, household, ratesOf, startupShares, startupValued } from "../src/calc/plans/index.ts";
import { readBook, type Book, type Kind } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { cashError, clashError, dateError, priceError, sourceError, storedDay } from "../src/screens/accounts/shares/checks.ts";
import { changeSaid, changesOf, dayOfPart, firstDay, optionsOf, roundsOf } from "../src/screens/accounts/shares/list.ts";
import { price, shares } from "../src/screens/accounts/shares/said.ts";
import { bookOf, cases, givenOf as givenOfCase } from "./calc-cases-read.ts";
import { device, FakeServer } from "./fake.ts";

const TODAY = dayOf("2026-06-01");

/** A made-up economy with a Startup Share account, and what is added to it. */
async function economy() {
  const server = new FakeServer();
  const { store } = await device(server);
  const id = createEconomy(store, "Home");
  const add = <K extends Kind>(kind: K, fields: Partial<Row<K>>) => store.create(kind, id, fields as never);
  const checking = add("account", { name: "Checking" });
  const startup = add("account", { name: "Acme shares", startup: true, taxRate: 0.3, valuationDiscount: 0.5 });
  const other = add("account", { name: "Other shares", startup: true });
  const event = add("event", { name: "Exit", date: "2027-01-01", unplanned: true });
  const book = (): Book => readBook(store, id)!;
  const shown = () => household(book(), givenOf({ today: TODAY, tax: { rates: {}, tables: {} }, rates: ratesOf(book()) }));
  return { store, id, add, checking, startup, other, event, book, shown };
}

test("what pefigo checks of a share change and an option", () => {
  const accounts = [
    { id: "cash", startup: false },
    { id: "acme", startup: true },
    { id: "other", startup: true },
  ];
  assert.equal(dateError(dayOf("2026-01-01")), undefined);
  assert.equal(dateError(undefined), "It needs a date.");
  // Day 0 is how pefigo stores no date.
  assert.equal(dateError(0), "It needs a date.");
  assert.equal(dateError(-1), undefined);

  assert.equal(priceError(0), undefined);
  assert.equal(priceError(null), undefined);
  assert.equal(priceError(1200.5), undefined);
  assert.match(priceError(-1)!, /can’t be below zero/);

  assert.equal(cashError(null, "acme", accounts), undefined);
  assert.equal(cashError("cash", "acme", accounts), undefined);
  assert.equal(cashError("acme", "acme", accounts), "The cash account can’t be the account that holds the shares.");
  assert.equal(cashError("other", "acme", accounts), "The cash account can’t be a Startup Share account.");
  // An account that isn't there any more is no Startup Share account.
  assert.equal(cashError("gone", "acme", accounts), undefined);

  assert.equal(sourceError("cash"), undefined);
  assert.equal(sourceError(null), "An option needs the account that pays the strike price.");
});

test("pefigo keeps one share change per account and stored day, which in an Event is the days after it", async () => {
  const { add, startup, other, event, book } = await economy();
  const first = add("shareChange", { account: startup, date: "2026-03-01", shares: 100, price: 1000 });
  const inEvent = add("shareChange", { account: startup, offset: 0, shares: -10, price: 500, event });
  const b = book();
  const row = (id: string) => b.shareChange.find((c) => c.id === id)!;
  assert.equal(storedDay(row(first)), dayOf("2026-03-01"));
  assert.equal(storedDay(row(inEvent)), 0);
  assert.equal(storedDay({ date: "", offset: null, event: null }), undefined);
  assert.equal(storedDay({ date: "", offset: null, event }), 0);

  const fresh = { id: "new", account: startup };
  // Another on the same real day is in the way, and one on another day or of another account isn't.
  assert.equal(clashError(b, fresh, { date: "2026-03-01", offset: null, event: null }), "This account already has a share change on that day. pefigo keeps one a day.");
  assert.equal(clashError(b, fresh, { date: "2026-03-02", offset: null, event: null }), undefined);
  assert.equal(clashError(b, { id: "new", account: other }, { date: "2026-03-01", offset: null, event: null }), undefined);
  // A row is never in its own way.
  assert.equal(clashError(b, row(first), row(first)), undefined);
  // The quirk: the same days after any Event's date collide, whatever day that comes to.
  assert.equal(clashError(b, fresh, { date: "", offset: 0, event: "another-event" }), "This account already has a share change that many days after an Event’s date. pefigo keeps one for each.");
  assert.equal(clashError(b, fresh, { date: "", offset: 1, event }), undefined);
  // And one on the Event's own day outside it doesn't, though it is the same day.
  assert.equal(clashError(b, fresh, { date: "2027-01-01", offset: null, event: null }), undefined);
  // Without a date there is nothing to collide with yet.
  assert.equal(clashError(b, fresh, { date: "", offset: null, event: null }), undefined);
});

test("what follows from a round, by hand", () => {
  // 10 000 000 before for 1 000 000 shares is 10 a share. 2 000 000 invested buys 200 000 new ones.
  assert.deepEqual(afterRound({ valuation: 10_000_000, shares: 1_000_000, investment: 2_000_000 }), { valuation: 12_000_000, shares: 1_200_000, pricePerShare: 10, values: true });
  // Nothing invested: the round only sets the price.
  assert.deepEqual(afterRound({ valuation: 4_500_000, shares: 300_000, investment: 0 }), { valuation: 4_500_000, shares: 300_000, pricePerShare: 15, values: true });
  // pefigo's hasSharesAndPrice: without shares or a valuation it values nothing.
  assert.equal(afterRound({ valuation: 0, shares: 1000, investment: 0 }).values, false);
  assert.equal(afterRound({ valuation: 1000, shares: 0, investment: 0 }).values, false);
  assert.equal(afterRound({ valuation: null, shares: null, investment: null }).pricePerShare, 0);
});

test("the steps from the price of a share to the balance, by hand", async () => {
  const { add, startup, event, shown } = await economy();
  add("round", { account: startup, date: "2025-01-01", valuation: 10_000_000, shares: 1_000_000, investment: 2_000_000, savedAt: 1 });
  add("round", { account: startup, date: "2027-06-01", valuation: 50_000_000, shares: 1_200_000, investment: 0, savedAt: 2 });
  add("round", { account: startup, offset: -400, valuation: 90_000_000, shares: 1_200_000, investment: 0, savedAt: 3, event });
  add("shareChange", { account: startup, date: "2025-02-01", shares: 1000, price: 4000 });
  add("shareChange", { account: startup, date: "2026-02-01", shares: -200, price: 3000 });
  add("shareChange", { account: startup, date: "2026-09-01", shares: 5000, price: 0 });
  const h = shown();
  const account = h.book.account.find((a) => a.id === startup)!;
  const valued = startupValued(h, account.id)!;
  // The round of 2025 values it: the later one is ahead, and the unplanned Event's isn't in the Baseline.
  assert.equal(valued.roundDate, "2025-01-01");
  assert.equal(valued.pricePerShare, 10);
  // 800 shares are left, which cost 4 each: 3 200.
  assert.equal(valued.atPrice, 8000);
  assert.equal(valued.afterDiscount, 4000);
  // 30 % tax on the gain of 4 000 − 3 200.
  assert.equal(valued.afterTax, 4000 - 0.3 * 800);
  const summary = startupShares(h).find((s) => s.accountId === startup)!;
  assert.equal(summary.sharesOwned, 800);
  assert.equal(summary.totalShares, 1_200_000);
  assert.equal(summary.avgPurchasePricePerShare, 4);
  assert.equal(summary.balance, valued.afterTax);
});

test("an account without a round that values it today has no steps", async () => {
  const { add, startup, other, shown } = await economy();
  add("round", { account: startup, date: "2027-06-01", valuation: 50_000_000, shares: 1_200_000, investment: 0, savedAt: 2 });
  add("shareChange", { account: startup, date: "2025-02-01", shares: 1000, price: 4000 });
  const h = shown();
  assert.equal(startupValued(h, startup), undefined);
  assert.equal(startupValued(h, other), undefined);
});

test("of two rounds on one day, the one saved last applies and is listed first", async () => {
  const { store, add, startup, event, book, shown } = await economy();
  const early = add("round", { account: startup, date: "2025-01-01", valuation: 1_000_000, shares: 100_000, investment: 0, savedAt: 100 });
  const late = add("round", { account: startup, date: "2025-01-01", valuation: 3_000_000, shares: 100_000, investment: 0, savedAt: 200 });
  const older = add("round", { account: startup, date: "2024-01-01", valuation: 500_000, shares: 100_000, investment: 0, savedAt: 900 });
  const ahead = add("round", { account: startup, offset: 10, valuation: 9_000_000, shares: 100_000, investment: 0, savedAt: 50, event });
  add("shareChange", { account: startup, date: "2024-02-01", shares: 100, price: 100 });
  let h = shown();
  const account = h.book.account.find((a) => a.id === startup)!;
  assert.equal(startupValued(h, account.id)!.roundId, late);
  assert.equal(startupValued(h, account.id)!.pricePerShare, 30);
  // pefigo's order: latest first, and of one day the one that applies.
  assert.deepEqual(
    roundsOf(book(), startup).map((r) => r.id),
    [ahead, late, early, older],
  );
  assert.equal(dayOfPart(book(), book().round.find((r) => r.id === ahead)!), dayOf("2027-01-11"));

  // Saving the other again, whatever changed, makes it the one that applies.
  store.update(book().round.find((r) => r.id === early)!, { savedAt: 300 });
  h = shown();
  assert.equal(startupValued(h, account.id)!.roundId, early);
  assert.equal(startupValued(h, account.id)!.pricePerShare, 10);
  assert.deepEqual(
    roundsOf(book(), startup).map((r) => r.id),
    [ahead, early, late, older],
  );
});

test("share changes are in the order they apply in, and options by the day they were granted", async () => {
  const { add, checking, startup, other, event, book } = await economy();
  const c = add("shareChange", { account: startup, date: "2026-05-01", shares: -40, price: 12_000 });
  const a = add("shareChange", { account: startup, date: "2025-01-01", shares: 100, price: 5000 });
  const inEvent = add("shareChange", { account: startup, offset: -700, shares: 10, price: 0, event });
  add("shareChange", { account: other, date: "2020-01-01", shares: 1, price: 1 });
  const late = add("option", { account: startup, source: checking, shares: 10, strike: 5, granted: "2026-01-01", end: "2030-01-01" });
  const early = add("option", { account: startup, source: checking, shares: 20, strike: 2, granted: "2024-01-01", end: "2031-01-01" });
  const none = add("option", { account: startup, source: checking, shares: 5, strike: 1, granted: "", end: "" });
  const b = book();
  // The one in the Event is on 2025-01-31, between the two.
  assert.deepEqual(
    changesOf(b, startup).map((x) => x.id),
    [a, inEvent, c],
  );
  assert.deepEqual(
    optionsOf(b, startup).map((x) => x.id),
    [none, early, late],
  );
  assert.deepEqual(changeSaid(b.shareChange.find((x) => x.id === a)!), ["+100\u00a0shares", "for 5\u00a0000\u00a0kr"]);
  assert.deepEqual(changeSaid(b.shareChange.find((x) => x.id === c)!), ["\u221240\u00a0shares", "for 12\u00a0000\u00a0kr"]);
});

test("a new round or share change starts on its Event's day, and else today", async () => {
  const { event, book } = await economy();
  assert.deepEqual(firstDay(book(), event, TODAY), { date: "", offset: 0, event });
  assert.deepEqual(firstDay(book(), null, TODAY), { date: "2026-06-01", offset: null, event: null });
  // An Event that isn't there is none.
  assert.deepEqual(firstDay(book(), "gone", TODAY), { date: "2026-06-01", offset: null, event: null });
});

test("how shares and their price are said", async () => {
  const { book } = await economy();
  assert.equal(shares(1000), "1\u00a0000\u00a0shares");
  assert.equal(shares(1), "1\u00a0share");
  assert.equal(shares(-1), "\u22121\u00a0share");
  assert.equal(shares(0), "0\u00a0shares");
  assert.equal(shares(0.5), "0,5\u00a0shares");
  assert.equal(shares(1000.5), "1\u00a0000,5\u00a0shares");
  assert.equal(shares(12.25), "12,25\u00a0shares");
  assert.equal(shares(1_200_000), "1\u00a0200\u00a0000\u00a0shares");
  assert.equal(price(book(), 13.2), "13,20\u00a0kr");
  assert.equal(price(book(), 10), "10,00\u00a0kr");
});

test("the last step is the balance pefigo shows, in every reference case", () => {
  let [accounts, valued] = [0, 0];
  for (const c of cases()) {
    const book = bookOf(c);
    if (!book.account.some((a) => a.startup)) continue;
    let h, summary;
    try {
      h = household(book, givenOfCase(c, book));
      summary = startupShares(h);
    } catch {
      continue;
    }
    for (const s of summary) {
      accounts++;
      const account = book.account.find((a) => a.id === s.accountId)!;
      let steps;
      try {
        steps = startupValued(h, account.id);
      } catch {
        continue;
      }
      // The balance is the Baseline's. An account of an unplanned Event is valued with its Event planned, and has none.
      if (s.balance === null) continue;
      assert.ok(steps, `${c.name}: ${account.name} has a balance and no steps`);
      assert.equal(steps.afterTax, s.balance, `${c.name}: ${account.name}`);
      // Each step takes something away, for shares that are worth something.
      if (s.sharesOwned > 0) assert.ok(steps.atPrice >= steps.afterDiscount, `${c.name}: ${account.name} discount`);
      valued++;
    }
  }
  assert.ok(valued > 30, `${accounts} Startup Share accounts, ${valued} with a balance`);
  console.log(`${accounts} Startup Share accounts, ${valued} with a balance compared`);
});
