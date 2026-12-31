// The Household that the screens share: one for a Book until the Book, the
// day or the tax answers change, and what its calculations miss is asked for
// once. With a made-up clock, page and Skatteverket.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOf, dayOf } from "../src/calc/day.ts";
import { accounts, forecastError, givenOf, household, netWorth, salaries, startForecast } from "../src/calc/plans/index.ts";
import { type Device, Households, type TaxSource, answer, plainOf, untilMidnight } from "../src/model/households.ts";
import { bookOfExport, convert } from "../src/model/pefigo.ts";
import { type TaxAnswers, type TaxQuestion, rateKey, tableKey } from "../src/tax/answers.ts";
import { type Tables, file, household as tables, row } from "./made.ts";

const ECONOMY = "00000000-0000-4000-8000-000000000001";
const bookOf = (made: Tables = tables()) => bookOfExport(convert(file(made), ECONOMY));

const home = { kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING", churchMember: false };
/** A rate of 30.62 is table 31 in pefigo. */
const rate = { "summa, inkl. kyrkoavgift": "31.5", "summa, exkl. kyrkoavgift": "30.62" };
const table = [
  { "antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "80000", "kolumn 1": "3100" },
  { "antal dgr": "30%", "inkomst fr.o.m.": "80001", "inkomst t.o.m.": "", "kolumn 1": "31" },
];

/** A device whose clock and timers the test moves, and whose page it shows. */
function madeDevice(at: Date) {
  const timers: { ms: number; work: () => void; cancelled: boolean }[] = [];
  const shown = new Set<() => void>();
  const device: Device = {
    now: () => new Date(made.at),
    after: (ms, work) => {
      const timer = { ms, work, cancelled: false };
      timers.push(timer);
      return () => void (timer.cancelled = true);
    },
    shown: (listener) => {
      shown.add(listener);
      return () => shown.delete(listener);
    },
  };
  const made = {
    at,
    device,
    timers,
    /** The timers that wait. */
    waiting: () => timers.filter((t) => !t.cancelled),
    /** Lets the one timer that waits go off. */
    ring: () => {
      const [timer, ...more] = made.waiting();
      assert.ok(timer && more.length === 0, "one timer waits");
      timer.cancelled = true;
      timer.work();
    },
    show: () => shown.forEach((listener) => listener()),
    listening: () => shown.size,
  };
  return made;
}

/** A Skatteverket on the device that answers when the test says so. */
function madeTax() {
  const listeners = new Set<() => void>();
  const made = {
    version: 0,
    current: { rates: {}, tables: {} } as TaxAnswers,
    wanted: [] as TaxQuestion[][],
    answers: () => made.current,
    want: (questions: readonly TaxQuestion[]) => {
      made.wanted.push([...questions]);
      return Promise.resolve();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** New answers have come. */
    answer: (more: Partial<TaxAnswers>) => {
      made.current = { rates: { ...made.current.rates, ...more.rates }, tables: { ...made.current.tables, ...more.tables } };
      made.version++;
      made.tell();
    },
    /** As when `failed` changes: something to say, and no new answers. */
    tell: () => listeners.forEach((listener) => listener()),
    listening: () => listeners.size,
  };
  return made satisfies TaxSource;
}

const NOON = new Date(2026, 5, 15, 12);
/** What was scheduled with queueMicrotask has run after this. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

test("every caller gets the same Household of a Book, made of the Book, today, the device's tax answers and the Book's rates", () => {
  const tax = madeTax();
  const households = new Households(tax, madeDevice(NOON).device);
  const book = bookOf();
  const h = households.of(book);
  assert.equal(households.of(book), h);
  assert.equal(h.book, book);
  assert.equal(dateOf(h.today), "2026-06-15");
  // Another Book has another one, and the first keeps its own.
  const edited = { ...book, account: [...book.account] };
  assert.notEqual(households.of(edited), h);
  assert.equal(households.of(edited), households.of(edited));
  assert.equal(households.of(book), h);
  assert.equal(households.version, 0);
  // It works out pefi's numbers as any Household does.
  assert.deepEqual(netWorth(h), netWorth(household(book, givenOf({ today: dayOf("2026-06-15"), tax: tax.current, rates: {} }))));
});

test("what a Household was made of can be posted, and gives the same in the Web Worker", () => {
  const tax = madeTax();
  const book = bookOf({ ...tables(), salary: [row.salary("salary-gross-0001", { is_gross: true, ...home, church_member: false })], salary_amount: [row.salaryAmount("amount-gross-0001", "salary-gross-0001")] });
  const withRate = { ...book, rate: [{ ...({} as (typeof book.rate)[number]), id: "rate-eur", currency: "EUR", rate: 11.5 }] };
  tax.current = { rates: { [rateKey(home, 2026)]: rate, [rateKey(home, 2025)]: rate }, tables: { [tableKey(31, 2026)]: table, [tableKey(31, 2025)]: table } };
  const h = new Households(tax, madeDevice(NOON).device).of(withRate);
  const job = plainOf(h);
  assert.equal(job.book, withRate);
  assert.deepEqual(job.given, { today: dayOf("2026-06-15"), tax: tax.current, rates: { EUR: 11.5 } });
  // The very answers and rates, not copies that could be others.
  assert.equal(job.given.tax, tax.current);
  assert.equal(job.given.rates, h.given.rates);
  // Plain data: it comes through a post unchanged.
  const posted = structuredClone(job);
  assert.deepEqual(posted, job);
  const there = household(posted.book, givenOf(posted.given));
  assert.equal(forecastError(h), null);
  assert.deepEqual(salaries(there), salaries(h));
  assert.deepEqual(accounts(there), accounts(h));
  assert.deepEqual(startForecast({ ...posted, params: { duration: 30 } }).missing, []);
  // A Household made elsewhere has nothing to post.
  assert.throws(() => plainOf(there), /wasn't made by useHousehold/);
});

test("the milliseconds until midnight are those of the user's own day", () => {
  assert.equal(untilMidnight(new Date(2026, 5, 15, 23, 59, 30)), 30_000);
  assert.equal(untilMidnight(new Date(2026, 5, 15, 0, 0, 0)), 24 * 3600_000);
  assert.equal(untilMidnight(new Date(2026, 11, 31, 23, 59, 59, 999)), 1);
});

test("at midnight the Household is another one, on a device that stays open", () => {
  const device = madeDevice(new Date(2026, 5, 15, 23, 59, 30));
  const households = new Households(madeTax(), device.device);
  const book = bookOf();
  let told = 0;
  const stop = households.subscribe(() => told++);
  const before = households.of(book);
  assert.deepEqual(device.waiting().map((t) => t.ms), [30_000]);

  // A timer that goes off early changes nothing, and waits for the rest.
  device.at = new Date(2026, 5, 15, 23, 59, 59, 990);
  device.ring();
  assert.equal(told, 0);
  assert.equal(households.of(book), before);
  assert.deepEqual(device.waiting().map((t) => t.ms), [10]);

  device.at = new Date(2026, 5, 16, 0, 0, 0, 2);
  device.ring();
  assert.equal(told, 1);
  assert.equal(households.version, 1);
  const after = households.of(book);
  assert.notEqual(after, before);
  assert.deepEqual([dateOf(before.today), dateOf(after.today)], ["2026-06-15", "2026-06-16"]);
  assert.equal(households.of(book), after);
  // And it waits for the next midnight.
  assert.deepEqual(device.waiting().map((t) => t.ms), [24 * 3600_000 - 2]);

  // A phone that slept through two midnights has no timer that went off: it looks when the page is shown again.
  device.at = new Date(2026, 5, 18, 7, 30);
  device.show();
  assert.equal(told, 2);
  assert.equal(dateOf(households.of(book).today), "2026-06-18");
  assert.deepEqual(device.waiting().map((t) => t.ms), [16.5 * 3600_000]);
  // Shown again on the same day, nothing is said.
  device.at = new Date(2026, 5, 18, 9);
  device.show();
  assert.equal(told, 2);
  assert.deepEqual(device.waiting().map((t) => t.ms), [15 * 3600_000]);

  // With nobody listening, nothing waits.
  stop();
  assert.deepEqual(device.waiting(), []);
  assert.equal(device.listening(), 0);
  // The day is still read from the clock, and a new listener hears of nothing it could have seen.
  device.at = new Date(2026, 5, 19, 9);
  assert.equal(dateOf(households.of(book).today), "2026-06-19");
  const stopAgain = households.subscribe(() => told++);
  assert.equal(households.version, 3);
  assert.equal(device.waiting().length, 1);
  stopAgain();
});

test("what a calculation misses of Skatteverket's is asked for once, and the Household is another one when it has come", async () => {
  const tax = madeTax();
  const device = madeDevice(NOON);
  const households = new Households(tax, device.device);
  const book = bookOf({ ...tables(), salary: [row.salary("salary-gross-0001", { is_gross: true, ...home, church_member: false })], salary_amount: [row.salaryAmount("amount-gross-0001", "salary-gross-0001")] });
  let told = 0;
  const stop = households.subscribe(() => told++);
  assert.equal(tax.listening(), 1);

  const first = households.of(book);
  // The forecast can't be loaded without the tax table, which says so as text and never throws at a screen.
  assert.match(forecastError(first) ?? "", /isn't on this device yet/);
  assert.match(answer(() => first.schedule()).error ?? "", /isn't on this device yet/);
  // Nothing is asked in the middle of the calculation, and right after it everything that was missed, at once.
  assert.equal(tax.wanted.length, 0);
  await settled();
  assert.equal(tax.wanted.length, 1);
  const rates = tax.wanted[0]!;
  assert.ok(rates.length > 0 && rates.every((q) => "home" in q && q.home.kommun === home.kommun));

  // Working it out again, as every render does, asks nothing again and changes nothing.
  for (let i = 0; i < 5; i++) {
    forecastError(households.of(book));
    salaries(households.of(book));
    await settled();
  }
  assert.equal(tax.wanted.length, 1);
  assert.equal(households.of(book), first);
  assert.deepEqual([told, households.version], [0, 0]);

  // Skatteverket can't be reached: TaxTables says so, with no new answers. Nothing here changes, and nothing is asked again.
  tax.tell();
  assert.equal(households.of(book), first);
  assert.equal(told, 0);

  // Answers that aren't the missing ones make another Household, which misses the same. Asking again right away would go round and round.
  tax.answer({ rates: { [rateKey({ kommun: "ANNAN", forsamling: "ANNAN" }, 2026)]: null } });
  assert.deepEqual([told, households.version], [1, 1]);
  const second = households.of(book);
  assert.notEqual(second, first);
  assert.match(forecastError(second) ?? "", /isn't on this device yet/);
  await settled();
  assert.equal(tax.wanted.length, 1);
  // Nor does the Household of a Book that was edited, within a minute. After that it asks once more, as the first time may have failed.
  const edited = { ...book };
  device.at = new Date(NOON.getTime() + 59_000);
  assert.match(forecastError(households.of(edited)) ?? "", /isn't on this device yet/);
  await settled();
  assert.equal(tax.wanted.length, 1);
  device.at = new Date(NOON.getTime() + 60_000);
  assert.match(forecastError(households.of({ ...book })) ?? "", /isn't on this device yet/);
  await settled();
  assert.equal(tax.wanted.length, 2);
  assert.deepEqual(tax.wanted[1], rates);

  // The rates come: the next Household has them, and misses the tables, which is another question.
  tax.answer({ rates: Object.fromEntries(rates.map((q) => [rateKey((q as { home: typeof home }).home, q.year), rate])) });
  assert.equal(told, 2);
  const third = households.of(book);
  assert.match(forecastError(third) ?? "", /tax table 31 of \d+ isn't on this device yet/);
  await settled();
  assert.equal(tax.wanted.length, 3);
  const asked = tax.wanted[2]!;
  assert.ok(asked.length > 0 && asked.every((q) => "table" in q && q.table === 31));

  // The tables come, and nothing is missing anymore.
  tax.answer({ tables: Object.fromEntries(asked.map((q) => [tableKey(31, q.year), table])) });
  const last = households.of(book);
  assert.equal(forecastError(last), null);
  assert.equal(salaries(last)[0]!.segmentsError, null);
  await settled();
  assert.equal(tax.wanted.length, 3);
  assert.deepEqual([told, households.version], [3, 3]);
  assert.equal(households.of(book), last);

  stop();
  assert.equal(tax.listening(), 0);
});

test("what a forecast in the Web Worker missed is asked for the same way", () => {
  const tax = madeTax();
  const device = madeDevice(NOON);
  const households = new Households(tax, device.device);
  const one: TaxQuestion = { home, year: 2026 };
  const two: TaxQuestion = { table: 31, year: 2026 };
  households.want([one]);
  households.want([one]);
  households.want([]);
  assert.deepEqual(tax.wanted, [[one]]);
  // Only what wasn't asked yet is passed on.
  households.want([one, two]);
  assert.deepEqual(tax.wanted, [[one], [two]]);
  device.at = new Date(NOON.getTime() + 59_999);
  households.want([one, two]);
  assert.equal(tax.wanted.length, 2);
  device.at = new Date(NOON.getTime() + 60_000);
  households.want([one, two]);
  assert.deepEqual(tax.wanted[2], [one, two]);
});

test("an answer is the value or the reason, as text", () => {
  assert.deepEqual(answer(() => 12), { value: 12 });
  assert.deepEqual(answer(() => undefined), { value: undefined });
  const failed = answer((): number => {
    throw new Error("no rate for EUR");
  });
  assert.deepEqual(failed, { error: "no rate for EUR" });
  assert.equal(failed.value, undefined);
  assert.deepEqual(answer(() => {
    throw "something else";
  }), { error: "something else" });
});
