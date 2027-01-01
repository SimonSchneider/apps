// Payday: the day's transfers and the moves between the accounts. Held
// against the Transfer Calculator, which is held against pefigo: on every day
// of every reference case that pefigo was asked about, Payday has the
// calculator's transfers, and the calculator's moves once every amount is
// typed. And what changes when an amount is typed, and what is kept of a day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { chargedDay, forecastStart, household, payday, startSkipped, transferCalculator } from "../src/calc/plans/index.ts";
import { moveKey, readKept, writeKept } from "../src/screens/money/payday/kept.ts";
import { bookOf, cases, givenOf, pefiTemplateId } from "./calc-cases-read.ts";
import { row } from "./made.ts";
import { bookOfTables, id, ids, made, on, tables } from "./money-made.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const recordedMoves = (moves: any[]) => moves.map((m) => ({ from: pefiTemplateId(m.from_account_id), to: pefiTemplateId(m.to_account_id), amount: m.amount }));

test("Payday has the calculator's transfers and moves on every recorded day of every reference case", (t) => {
  let [count, days, compared, withMoves, recorded, failing, incomplete] = [0, 0, 0, 0, 0, 0, 0];
  for (const c of cases()) {
    count++;
    const book = bookOf(c);
    const h = household(book, givenOf(c, book));
    const asked: { day: number; amounts: Record<string, number>; want: any }[] = [{ day: h.today, amounts: {}, want: c.expect["transfer_calculator"] }];
    if (c.given.transfer_amounts) asked.push({ day: h.today, amounts: c.given.transfer_amounts, want: c.expect["transfer_calculator_entered"] });
    for (const [i, d] of (c.given.transfer_days ?? []).entries()) asked.push({ day: dayOf(d.day), amounts: d.amounts, want: c.expect["transfer_calculator_days"][i] });
    for (const a of asked) {
      const entered = Object.fromEntries(Object.entries(a.amounts).map(([old, amount]) => [pefiTemplateId(old), amount]));
      let calculator;
      try {
        calculator = transferCalculator(h, a.day, entered);
      } catch {
        assert.throws(() => payday(h, a.day, entered), c.name);
        failing++;
        continue;
      }
      days++;
      const mine = payday(h, a.day, entered);
      assert.equal(mine.day, calculator.day);
      // The same transfers, the known ones and the ones to type in each in the calculator's order, and all of them by priority.
      const known = mine.transfers.filter((x) => x.kind !== "typed");
      const typed = mine.transfers.filter((x) => x.kind === "typed");
      assert.deepEqual(known.map((x) => [x.id, x.expected]), calculator.charged.map((x) => [x.id, x.amount]), c.name);
      assert.deepEqual(typed.map((x) => [x.id, x.entered ?? 0]), calculator.needsAmount.map((x) => [x.id, x.amount]), c.name);
      assert.deepEqual(mine.transfers.map((x) => x.priority), mine.transfers.map((x) => x.priority).sort((x, y) => x - y), c.name);
      // With every amount typed as Payday counts it, the calculator moves the same.
      const all = Object.fromEntries(typed.map((x) => [x.id, x.entered ?? x.expected]));
      const full = transferCalculator(h, a.day, all);
      if (full.ready) {
        compared++;
        assert.deepEqual(mine.moves, full.moves, c.name);
        assert.equal(mine.incomplete, full.incomplete, c.name);
      }
      // And where pefigo worked the moves out itself, they are pefigo's.
      if (a.want?.ready && a.want.transfers != null && typed.every((x) => x.entered !== undefined)) {
        recorded++;
        assert.deepEqual(mine.moves, recordedMoves(a.want.transfers), c.name);
      }
      // What an account gets and gives is the transfers' amounts.
      const sum = (pick: "in" | "out") => mine.accounts.reduce((total, account) => total + account[pick], 0);
      const moved = (side: "from" | "to") => mine.transfers.reduce((total, x) => total + (x[side] !== null && x.amount !== null ? x.amount : 0), 0);
      assert.ok(Math.abs(sum("out") - moved("from")) < 1e-6 && Math.abs(sum("in") - moved("to")) < 1e-6, c.name);
      if (mine.moves.length > 0) withMoves++;
      if (mine.incomplete) incomplete++;
    }
  }
  t.diagnostic(`${count} cases, ${days} days, moves compared with the calculator's on ${compared} and with pefigo's recorded ones on ${recorded}, ${withMoves} days with moves, ${incomplete} incomplete, ${failing} days where the calculator fails too`);
  assert.ok(days > 800 && compared > 80 && recorded > 5);
});

const TWENTY_FIFTH = dayOf("2026-06-25");

test("before an amount is typed, Payday counts with what is expected, where the calculator has nothing", () => {
  const h = made();
  const before = payday(h, TWENTY_FIFTH);
  assert.deepEqual(
    before.transfers.map((x) => [x.name, x.kind, x.expected, x.entered, x.amount]),
    [
      ["Acme", "fixed", 41000, undefined, 41000],
      ["Pay", "typed", 31000, undefined, 31000],
      ["Top-up", "typed", 1500, undefined, 1500],
    ],
  );
  assert.deepEqual(before.moves, [{ from: id(ids.checking), to: id(ids.savings), amount: 1500 }]);
  assert.deepEqual(before.accounts, [
    { id: id(ids.checking), in: 72000, out: 1500 },
    { id: id(ids.savings), in: 1500, out: 0 },
  ]);
  assert.equal(before.incomplete, false);
  // pefigo's calculator has no moves until an amount is typed.
  const calculator = transferCalculator(h, TWENTY_FIFTH);
  assert.deepEqual([calculator.ready, calculator.moves], [false, []]);
});

test("a typed amount takes the place of the expected one, and the others stay expected", () => {
  const h = made();
  const entered = { [id(ids.topUp)]: 1800 };
  const after = payday(h, TWENTY_FIFTH, entered);
  assert.deepEqual(
    after.transfers.map((x) => [x.name, x.entered, x.amount]),
    [
      ["Acme", undefined, 41000],
      ["Pay", undefined, 31000],
      ["Top-up", 1800, 1800],
    ],
  );
  assert.deepEqual(after.moves, [{ from: id(ids.checking), to: id(ids.savings), amount: 1800 }]);
  assert.deepEqual(after.accounts, [
    { id: id(ids.checking), in: 72000, out: 1800 },
    { id: id(ids.savings), in: 1800, out: 0 },
  ]);
  // With every amount typed, it is the calculator's result.
  const all = { ...entered, [id(ids.pay)]: 30250.5 };
  assert.deepEqual(payday(h, TWENTY_FIFTH, all).moves, transferCalculator(h, TWENTY_FIFTH, all).moves);
  assert.equal(payday(h, TWENTY_FIFTH, all).accounts[0]!.in, 41000 + 30250.5);
  // An amount for a transfer that needs none changes nothing.
  assert.deepEqual(payday(h, TWENTY_FIFTH, { [id(ids.acme)]: 1 }), payday(h, TWENTY_FIFTH));
});

test("a share is of what the account holds when its turn comes, and a move is only between two accounts", () => {
  const h = made();
  const day = payday(h, dayOf("2026-06-27"));
  assert.deepEqual(
    day.transfers.map((x) => [x.name, x.kind, x.priority, x.amount]),
    [
      ["Rent", "fixed", 0, 9000],
      ["Streaming", "fixed", 0, 129],
      // 10 % of the 40 000 it started the day with, less the rent and the streaming.
      ["Saving", "percent", 2, (40000 - 9000 - 129) * 0.1],
    ],
  );
  // 3 087,10 as a whole number.
  assert.deepEqual(day.moves, [{ from: id(ids.checking), to: id(ids.savings), amount: 3087 }]);
});

test("balances recorded after the day's transfers leave the forecast without those transfers", () => {
  const day = dayOf("2026-06-27");
  const given = tables();
  given["account_snapshot"]!.push(row.snapshot(ids.checking, day, "fixed(27784)"), row.snapshot(ids.savings, day, "fixed(103087)"));
  const h = on(bookOfTables(given), day);
  assert.equal(forecastStart(h), "2026-06-28");
  // Payday itself still says what was moved, from what the accounts held before.
  assert.deepEqual(payday(h, day), payday(made(), day));
});

test("Forecast Start Days that skip what comes after a payday are said", () => {
  const withStart = (days: string) => on(bookOfTables({ ...tables(), app_setting: [row.setting("forecast_start_days", days)] }), dayOf("2026-06-25"));
  const paid = dayOf("2026-06-25");
  assert.equal(startSkipped(made(), paid), undefined);
  assert.equal(startSkipped(withStart("*-*-25"), paid), "2026-07-25");
  // It would have started on the 1st with the day's own balances too.
  assert.equal(startSkipped(withStart("*-*-01"), paid), undefined);
});

test("a day without transfers has none, and the nearest days with some are found", () => {
  const h = made();
  const empty = payday(h, dayOf("2026-06-15"));
  assert.deepEqual([empty.transfers, empty.moves, empty.accounts, empty.incomplete], [[], [], [], false]);
  assert.equal(chargedDay(h, dayOf("2026-06-15")), dayOf("2026-06-25"));
  assert.equal(chargedDay(h, dayOf("2026-06-25")), dayOf("2026-06-27"));
  assert.equal(chargedDay(h, dayOf("2026-06-28")), dayOf("2026-07-25"));
  assert.equal(chargedDay(h, dayOf("2026-06-15"), -1), dayOf("2026-05-28"));
  assert.equal(chargedDay(h, dayOf("2026-06-27"), -1), dayOf("2026-06-25"));
  // What is disabled, not started or left out of the Baseline isn't a day to go to.
  assert.equal(payday(h, dayOf("2026-06-27")).transfers.some((x) => ["Off", "Later", "Old", "Cabin payment"].includes(x.name)), false);
});

test("what was typed and ticked is kept by economy and day, on the device", () => {
  const stored = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) };
  try {
    const move = { from: "a", to: "b", amount: 1500 };
    assert.deepEqual(readKept("economy", "2026-06-25"), { entered: {}, done: [] });
    writeKept("economy", "2026-06-25", { entered: { pay: 30000 }, done: [moveKey(move)] });
    assert.deepEqual(readKept("economy", "2026-06-25"), { entered: { pay: 30000 }, done: ["a>b=1500"] });
    // Another day and another economy have their own.
    assert.deepEqual(readKept("economy", "2026-06-27"), { entered: {}, done: [] });
    assert.deepEqual(readKept("other", "2026-06-25"), { entered: {}, done: [] });
    // A move whose amount changed isn't the one that was ticked.
    assert.notEqual(moveKey({ ...move, amount: 1800 }), moveKey(move));
    // A tick from when moves had fractions is still the tick of that move.
    writeKept("economy", "2026-06-25", { entered: {}, done: ["a>b=3087.1000000000004", "a>c=0.5", "b>c=1500"] });
    assert.deepEqual(readKept("economy", "2026-06-25").done, ["a>b=3087", "a>c=1", "b>c=1500"]);
    // Only the latest days stay.
    for (let d = 1; d <= 9; d++) writeKept("economy", `2026-07-0${d}`, { entered: { pay: d }, done: [] });
    assert.deepEqual(Object.keys(JSON.parse(stored.get("pefi.payday.economy")!)), ["2026-07-02", "2026-07-03", "2026-07-04", "2026-07-05", "2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09"]);
    assert.deepEqual(readKept("economy", "2026-06-25"), { entered: {}, done: [] });
    // Nothing typed and nothing ticked isn't kept.
    writeKept("economy", "2026-07-09", { entered: {}, done: [] });
    assert.equal("2026-07-09" in JSON.parse(stored.get("pefi.payday.economy")!), false);
    // What isn't as it should be is read as nothing.
    stored.set("pefi.payday.economy", '{"2026-07-08":{"entered":{"pay":"much","rent":9000},"done":"yes"}}');
    assert.deepEqual(readKept("economy", "2026-07-08"), { entered: { rent: 9000 }, done: [] });
    stored.set("pefi.payday.economy", "not json");
    assert.deepEqual(readKept("economy", "2026-07-08"), { entered: {}, done: [] });
  } finally {
    delete (globalThis as any).localStorage;
  }
});
