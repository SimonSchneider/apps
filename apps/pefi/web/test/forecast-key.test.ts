// The key a forecast is shared and kept by: the same for the same data and
// question, another for any change, and what it costs to work out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical, forecastKey } from "../src/forecast/key.ts";
import { ownerBook, ownerPlainGiven } from "./calc-cases-owner.ts";

const VERSION = "/assets/worker-ABC.js";

test("the same data and question have the same key, however they were written down", () => {
  const made = { book: ownerBook(), given: ownerPlainGiven() };
  // Another Book of the same rows, as after the app was opened again.
  const again = { book: structuredClone(made.book), given: structuredClone(made.given) };
  const key = forecastKey(made, { params: { samples: 2000, groupBy: "type" } }, VERSION);
  assert.match(key, /^[0-9a-z]{16}$/);
  assert.equal(forecastKey(again, { params: { groupBy: "type", samples: 2000 } }, VERSION), key);
  assert.equal(forecastKey(made, { params: { samples: 2000, groupBy: "type", seed: undefined } }, VERSION), key);
});

test("anything that a forecast is worked out from changes the key", () => {
  const made = { book: ownerBook(), given: ownerPlainGiven() };
  const asked = { params: { samples: 2000 } };
  const key = forecastKey(made, asked, VERSION);
  const others: [string, string][] = [
    ["the question", forecastKey(made, { params: { samples: 2001 } }, VERSION)],
    ["the seed", forecastKey(made, { params: { samples: 2000, seed: 1 } }, VERSION)],
    ["an Event's date for this view", forecastKey(made, { params: { samples: 2000, events: { e: "2030-01-01" } } }, VERSION)],
    ["a band of the sum", forecastKey(made, { ...asked, band: 0.8 }, VERSION)],
    ["the calculations", forecastKey(made, asked, "/assets/worker-DEF.js")],
    ["the day", forecastKey({ ...made, given: { ...made.given, today: made.given.today + 1 } }, asked, VERSION)],
    ["an exchange rate", forecastKey({ ...made, given: { ...made.given, rates: { EUR: 11.6 } } }, asked, VERSION)],
    ["the tax answers", forecastKey({ ...made, given: { ...made.given, tax: { rates: {}, tables: made.given.tax.tables } } }, asked, VERSION)],
  ];
  // One balance by one öre, and one name.
  const balances = made.book.balance.map((b, i) => (i === 700 ? { ...b, amount: `fixed(${Number(/[-\d.]+/.exec(b.amount)![0]) + 0.01})` } : b));
  others.push(["a balance", forecastKey({ ...made, book: { ...made.book, balance: balances } }, asked, VERSION)]);
  others.push(["a name", forecastKey({ ...made, book: { ...made.book, account: made.book.account.map((a, i) => (i === 3 ? { ...a, name: `${a.name}!` } : a)) } }, asked, VERSION)]);
  for (const [what, other] of others) assert.notEqual(other, key, what);
  assert.equal(new Set(others.map(([, other]) => other)).size, others.length);
});

test("fields in another order are the same question", () => {
  assert.equal(canonical({ b: 1, a: { d: [2, { f: 1, e: 2 }], c: null } }), canonical({ a: { c: null, d: [2, { e: 2, f: 1 }] }, b: 1 }));
  assert.notEqual(canonical({ a: [1, 2] }), canonical({ a: [2, 1] }));
});

test("the key of a household of 2,000 rows: some milliseconds once, and next to nothing after", () => {
  const book = ownerBook();
  const rows = Object.values(book).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 1), 0);
  const given = ownerPlainGiven();
  const first: number[] = [];
  // A new Book each time, as after an edit.
  for (let i = 0; i < 9; i++) {
    const made = { book: structuredClone(book), given };
    const from = performance.now();
    forecastKey(made, { params: {} }, VERSION);
    first.push(performance.now() - from);
  }
  const made = { book, given };
  forecastKey(made, { params: {} }, VERSION);
  const from = performance.now();
  for (let i = 0; i < 1000; i++) forecastKey(made, { params: { samples: i } }, VERSION);
  const later = (performance.now() - from) / 1000;
  const median = first.sort((a, b) => a - b)[4]!;
  console.log(`  ${rows} rows, ${JSON.stringify(book).length} characters: ${median.toFixed(1)} ms for a new Book, ${(later * 1000).toFixed(0)} µs for another question of the same`);
  assert.ok(rows > 1900);
  assert.ok(median < 100, `${median} ms`);
  assert.ok(later < 1, `${later} ms`);
});
