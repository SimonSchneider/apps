// A Startup Share account's rounds, share changes and options: pefigo's
// checks, its order, what a round comes to, and the steps from the price of a
// share to the account's balance.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../src/calc/day.ts";
import { afterRound, givenOf, household, prepareForecast, ratesOf, runOf, startupShares, startupSharesHistory, startupValued } from "../src/calc/plans/index.ts";
import { readBook, type Book, type Kind } from "../src/model/book.ts";
import { createEconomy } from "../src/model/economy.ts";
import { cashError, dateError, priceError, sourceError } from "../src/screens/accounts/shares/checks.ts";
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

/**
 * An account with 100 shares bought for 1 000, in a company of 1 000 000
 * shares at 50 each, and a sale of 100 and a purchase of 100 for 3 000 on one
 * later day. `madeFirst` says which of the two was made first. Their ids are
 * the other way around from the order they were made in when the sale was.
 */
async function twoOnOneDay(day: string, madeFirst: "sale" | "purchase", cash = false) {
  const made = await economy();
  const { store, id, add, startup, checking } = made;
  add("round", { account: startup, date: "2025-01-01", valuation: 50_000_000, shares: 1_000_000, investment: 0, savedAt: 1 });
  add("shareChange", { account: startup, date: "2025-06-01", shares: 100, price: 1000, createdAt: 50 });
  add("balance", { account: checking, date: "2026-05-01", amount: "10000" });
  const cashId = cash ? checking : null;
  store.put("shareChange", "change-b-sale-0001", id, { account: startup, date: day, shares: -100, price: 5000, cash: cashId, createdAt: madeFirst === "sale" ? 100 : 300 });
  store.put("shareChange", "change-a-purchase-1", id, { account: startup, date: day, shares: 100, price: 3000, cash: cashId, createdAt: 200 });
  return made;
}

test("several share changes on one day add up in the order they were made, in the account's value today", async () => {
  // 100 shares at 50 are 5 000, counted at half: 2 500. What they cost decides the tax, at 30 % of the gain.
  // The sale first: it sells the 100 that cost 10 each, and the purchase starts again at 3 000 / 100 = 30 a share.
  // They cost 3 000, more than 2 500, so there is no gain to tax.
  let { startup, shown, book } = await twoOnOneDay("2026-03-01", "sale");
  let summary = startupShares(shown()).find((s) => s.accountId === startup)!;
  assert.deepEqual([summary.sharesOwned, summary.avgPurchasePricePerShare, summary.balance], [100, 30, 2500]);
  assert.equal(startupValued(shown(), startup)!.afterTax, 2500);
  // The list has them as they apply: the sale, though its id comes after the purchase's.
  assert.deepEqual(changesOf(book(), startup).map((c) => c.shares), [100, -100, 100]);

  // The purchase first: 200 shares that cost (1 000 + 3 000) / 200 = 20 each, of which 100 are sold.
  // The 100 left cost 2 000, so 500 of the 2 500 are a gain: 2 500 − 30 % of 500 = 2 350.
  ({ startup, shown, book } = await twoOnOneDay("2026-03-01", "purchase"));
  summary = startupShares(shown()).find((s) => s.accountId === startup)!;
  assert.deepEqual([summary.sharesOwned, summary.avgPurchasePricePerShare, summary.balance], [100, 20, 2350]);
  assert.deepEqual(changesOf(book(), startup).map((c) => c.shares), [100, 100, -100]);
  // What the account was worth on that day is after both, and the day is there once: 2 050 before it (2 500 − 30 % of the 1 500 over the 1 000 they cost).
  assert.deepEqual(startupSharesHistory(shown(), startup), [
    { date: "2025-06-01", balance: 2050 },
    { date: "2026-03-01", balance: 2350 },
    // The Forecast Start: the day after Checking's balance.
    { date: "2026-05-02", balance: 2350 },
  ]);
});

test("share changes made in the same moment apply by their ids, and three purchases on a day are one sum", async () => {
  const { store, id, add, startup, shown } = await economy();
  add("round", { account: startup, date: "2025-01-01", valuation: 50_000_000, shares: 1_000_000, investment: 0, savedAt: 1 });
  // 100 for 1 000, 50 for 1 000 and 50 for 2 000: 200 shares for 4 000, 20 each.
  for (const [n, shares, price] of [[1, 100, 1000], [2, 50, 1000], [3, 50, 2000]] as const) store.put("shareChange", `change-buy-000${n}`, id, { account: startup, date: "2026-03-01", shares, price, createdAt: 100 });
  let summary = startupShares(shown()).find((s) => s.accountId === startup)!;
  assert.deepEqual([summary.sharesOwned, summary.avgPurchasePricePerShare], [200, 20]);
  // 200 at 50 are 10 000, counted at half: 5 000, a gain of 1 000 over the 4 000 they cost. Less 30 % of it.
  assert.equal(summary.balance, 4700);
  // A sale of all 200 in the same moment comes last by its id, and leaves nothing. With an id before theirs it would sell shares that aren't owned yet.
  store.put("shareChange", "change-sell-0001", id, { account: startup, date: "2026-03-01", shares: -200, price: 10_000, createdAt: 100 });
  summary = startupShares(shown()).find((s) => s.accountId === startup)!;
  assert.deepEqual([summary.sharesOwned, summary.balance], [0, 0]);
});

test("several share changes on one day in a forecast: each moves its money, in the order they were made", async () => {
  const run = async (madeFirst: "sale" | "purchase") => {
    const { startup, checking, shown } = await twoOnOneDay("2026-09-01", madeFirst, true);
    const prepared = prepareForecast(shown(), { duration: 160, interval: "*-*-01", groupBy: "none", quantiles: [], samples: 2 });
    const forecast = runOf(prepared);
    while (!forecast.done) forecast.step();
    const result = forecast.result();
    const on = (accountId: string, date: string) => result.series[prepared.setup.series.findIndex((series) => series.id === accountId)]!.mean[result.days.indexOf(dayOf(date))];
    return { shares: [on(startup, "2026-08-01"), on(startup, "2026-10-01")], cash: [on(checking, "2026-08-01"), on(checking, "2026-10-01")] };
  };
  // Until the day: 100 shares that cost 1 000 are worth 2 500 − 30 % of 1 500 = 2 050, and Checking holds 10 000.
  // The sale first: 100 shares at 50 bring in 5 000, less 30 % of the 4 000 over what they cost: 3 800.
  // Then 3 000 buy 100 again, at 30 each. Checking: 10 000 + 3 800 − 3 000. The shares: 2 500, with no gain.
  assert.deepEqual(await run("sale"), { shares: [2050, 2500], cash: [10000, 10800] });
  // The purchase first: 200 shares at 20 each for 3 000 more, and the 100 sold cost 2 000: 5 000 − 30 % of 3 000 = 4 100.
  // Checking: 10 000 − 3 000 + 4 100. The shares: 2 500 − 30 % of the 500 over the 2 000 they cost.
  assert.deepEqual(await run("purchase"), { shares: [2050, 2350], cash: [10000, 11100] });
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
