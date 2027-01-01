// Exchange rates: what is asked of the rate server, what is made of its
// answer, and what is stored. The server is a fake one: the real one is only
// tried by hand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createEconomy } from "../src/model/economy.ts";
import { rateId } from "../src/model/ids.ts";
import { countIn, fetchRate, foreign, putRate, rateUrl, RateError, readAnswer, refreshRates, stale, storedRate, unfetchedSaid } from "../src/screens/settings/rates.ts";
import { amountSaid, percentSaid } from "../src/ui/fields/plain.ts";
import { device, FakeServer } from "./fake.ts";

const answer = (base: string, to: string, rate: number, date = "2026-12-30") => JSON.stringify({ amount: 1, base, date, rates: { [to]: rate } });

/** A rate server that knows these rates to SEK, and notes what it was asked. */
function server(rates: Record<string, number>, asked: string[] = []) {
  return async (url: string) => {
    asked.push(url);
    const base = new URL(url).searchParams.get("base")!;
    const to = new URL(url).searchParams.get("symbols")!;
    const rate = rates[base];
    if (rate === undefined) return { ok: false, status: 404, text: async () => "not found" };
    return { ok: true, status: 200, text: async () => answer(base, to, rate) };
  };
}

const online = () => true;

async function economy() {
  const { store } = await device(new FakeServer());
  const id = createEconomy(store, "Home");
  return { store, row: store.get("economy", id)! };
}

test("the request is pefigo's", () => {
  assert.equal(rateUrl("EUR", "SEK"), "https://api.frankfurter.dev/v1/latest?base=EUR&symbols=SEK");
  assert.deepEqual(foreign("SEK"), ["EUR", "USD", "GBP"]);
  assert.deepEqual(foreign("EUR"), ["SEK", "USD", "GBP"]);
});

test("an answer is read as a rate and the day it is of", () => {
  assert.deepEqual(readAnswer(answer("EUR", "SEK", 11.4725), "SEK"), { rate: 11.4725, date: "2026-12-30" });
  assert.deepEqual(readAnswer('{"rates":{"SEK":10.5}}', "SEK"), { rate: 10.5, date: "" });
  assert.throws(() => readAnswer("<html>", "SEK"), RateError);
  assert.throws(() => readAnswer('{"rates":{"NOK":1.02}}', "SEK"), /no rate to SEK/);
  assert.throws(() => readAnswer('{"rates":{"SEK":0}}', "SEK"), /no rate to SEK/);
});

test("fetching says why it couldn't", async () => {
  assert.deepEqual(await fetchRate("EUR", "SEK", server({ EUR: 11.5 }), online), { rate: 11.5, date: "2026-12-30" });
  await assert.rejects(fetchRate("EUR", "SEK", server({ EUR: 11.5 }), () => false), /offline/);
  await assert.rejects(fetchRate("USD", "SEK", server({ EUR: 11.5 }), online), /an error \(404\)/);
  await assert.rejects(
    fetchRate("EUR", "SEK", async () => Promise.reject(new TypeError("Failed to fetch")), online),
    /couldn’t be reached/,
  );
});

test("fetched rates are stored under the currency, with their day", async () => {
  const { store, row } = await economy();
  const asked: string[] = [];
  const done = await refreshRates(store, row, "SEK", undefined, server({ EUR: 11.5, USD: 10.25, GBP: 13 }, asked), online);
  assert.deepEqual(done, { fetched: ["EUR", "USD", "GBP"], failed: undefined, unfetched: [] });
  assert.deepEqual(asked.sort(), ["EUR", "GBP", "USD"].map((code) => rateUrl(code, "SEK")));
  const eur = store.get("rate", rateId(row.id, "EUR"))!;
  assert.deepEqual([eur.currency, eur.rate, eur.date, eur.scope], ["EUR", 11.5, "2026-12-30", row.id]);
  assert.equal(store.all("rate").length, 3);
  // Again changes nothing: one rate for each currency.
  await refreshRates(store, row, "SEK", undefined, server({ EUR: 11.5, USD: 10.25, GBP: 13 }), online);
  assert.equal(store.all("rate").length, 3);
});

test("a rate that can't be fetched keeps the one that is stored", async () => {
  const { store, row } = await economy();
  putRate(store, row.id, "USD", 9.9, "2026-12-01");
  const done = await refreshRates(store, row, "SEK", undefined, server({ EUR: 11.5 }), online);
  assert.deepEqual(done.fetched, ["EUR"]);
  assert.match(done.failed!, /404/);
  // Which ones weren't, for the screen to name.
  assert.deepEqual(done.unfetched, ["USD", "GBP"]);
  assert.equal(storedRate(store, row.id, "USD")!.rate, 9.9);
  assert.equal(storedRate(store, row.id, "GBP"), undefined);
});

test("the screen names the currencies whose rate wasn't fetched, unless none was", () => {
  assert.equal(unfetchedSaid(["GBP"], 3), "The rate of GBP");
  assert.equal(unfetchedSaid(["USD", "GBP"], 3), "The rates of USD and GBP");
  assert.equal(unfetchedSaid(["EUR", "USD", "GBP"], 3), "The rates");
});

test("only a missing rate or a fetched one of an earlier day is fetched without asking", async () => {
  const { store, row } = await economy();
  assert.equal(stale(undefined, "2026-12-31"), true);
  putRate(store, row.id, "EUR", 11, ""); // typed by hand
  putRate(store, row.id, "USD", 10, "2026-12-30");
  putRate(store, row.id, "GBP", 13, "2026-12-31");
  assert.equal(stale(storedRate(store, row.id, "EUR"), "2026-12-31"), false);
  assert.equal(stale(storedRate(store, row.id, "USD"), "2026-12-31"), true);
  assert.equal(stale(storedRate(store, row.id, "GBP"), "2026-12-31"), false);
  const asked: string[] = [];
  await refreshRates(store, row, "SEK", (_, stored) => stale(stored, "2026-12-31"), server({ EUR: 11.5, USD: 10.25, GBP: 14 }, asked), online);
  assert.deepEqual(asked, [rateUrl("USD", "SEK")]);
  assert.equal(storedRate(store, row.id, "EUR")!.rate, 11);
  assert.equal(storedRate(store, row.id, "USD")!.rate, 10.25);
});

test("counting in another currency turns the rates around", async () => {
  const { store, row } = await economy();
  putRate(store, row.id, "EUR", 10, "2026-12-30");
  putRate(store, row.id, "USD", 8, "2026-12-29");
  countIn(store, row, "SEK", "EUR");
  assert.equal(store.get("economy", row.id)!.currency, "EUR");
  // 1 SEK is a tenth of a euro, and a dollar that cost 8 kr costs 0,80 euro.
  assert.deepEqual([storedRate(store, row.id, "SEK")!.rate, storedRate(store, row.id, "SEK")!.date], [0.1, "2026-12-30"]);
  assert.deepEqual([storedRate(store, row.id, "USD")!.rate, storedRate(store, row.id, "USD")!.date], [0.8, "2026-12-29"]);
  // The euro needs no rate any more, and the pound never had one.
  assert.equal(storedRate(store, row.id, "EUR"), undefined);
  assert.equal(storedRate(store, row.id, "GBP"), undefined);
});

test("without a rate to the new currency, the old rates mean nothing and go", async () => {
  const { store, row } = await economy();
  putRate(store, row.id, "USD", 8, "2026-12-29");
  countIn(store, row, "SEK", "EUR");
  assert.equal(store.get("economy", row.id)!.currency, "EUR");
  assert.equal(store.all("rate").length, 0);
});

test("a list says an uncertain value shortly", () => {
  const plain = (text: string) => text.replace(/\s/g, " ");
  assert.equal(plain(amountSaid("42000", "SEK")), "42 000 kr");
  assert.equal(plain(amountSaid("normal(45000,1500)", "SEK")), "about 45 000 kr");
  assert.equal(plain(amountSaid("uniform(1000,2000)", "SEK")), "1 000–2 000 kr");
  assert.equal(amountSaid("something else"), "something else");
  assert.equal(plain(percentSaid("0.07")), "7 %");
  assert.equal(plain(percentSaid("normal(0.07,0.02)")), "about 7 %");
  assert.equal(plain(percentSaid("uniform(0.05,0.09)")), "5 % to 9 %");
});
