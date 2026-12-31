import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { cached, latestRates, rateRows, readRates, tableNumberOf, tableRows, type Row } from "../swe/skatteverket.ts";

const DAY_MS = 24 * 3600_000;

/** What Skatteverket has, and the requests it got. */
let rows: (query: URLSearchParams) => Row[] = () => [];
let offline = false;
const requests: { url: URL; accept: string | null }[] = [];

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  requests.push({ url, accept: new Headers(init?.headers).get("Accept") });
  if (offline) throw new TypeError("fetch failed");
  const all = rows(url.searchParams);
  const offset = Number(url.searchParams.get("_offset"));
  return Response.json({ resultCount: all.length, results: all.slice(offset, offset + Number(url.searchParams.get("_limit"))) });
};

const kept = new Map<string, string>();
globalThis.localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } as Storage;

beforeEach(() => {
  rows = () => [];
  offline = false;
  requests.length = 0;
  kept.clear();
});

const rate = (kommun: string, församling: string, inkl: string, exkl: string): Row => ({ kommun, församling, "summa, inkl. kyrkoavgift": inkl, "summa, exkl. kyrkoavgift": exkl });

test("rows are read page by page, from the dataset they're in", async () => {
  rows = () => Array.from({ length: 1100 }, (_, i) => ({ n: `${i}` }));
  const all = await rateRows({ år: "2026", kommun: "EXEMPELKOMMUN" });
  assert.deepEqual(all.map((r) => r["n"]), Array.from({ length: 1100 }, (_, i) => `${i}`));
  assert.deepEqual(requests.map((r) => r.url.search), [0, 500, 1000].map((offset) => `?%C3%A5r=2026&kommun=EXEMPELKOMMUN&_limit=500&_offset=${offset}`));
  assert.ok(requests.every((r) => r.accept === "application/json" && r.url.origin === "https://skatteverket.entryscape.net" && r.url.pathname.endsWith("/c67b320b-ffee-4876-b073-dd9236cd2a99")));

  requests.length = 0;
  rows = () => [{ "antal dgr": "30%" }];
  assert.deepEqual(await tableRows({ år: "2026", tabellnr: "32", "antal dgr": "30%" }), [{ "antal dgr": "30%" }]);
  assert.equal(requests[0]!.url.search, "?%C3%A5r=2026&tabellnr=32&antal+dgr=30%25&_limit=500&_offset=0");
  assert.ok(requests[0]!.url.pathname.endsWith("/88320397-5c32-4c16-ae79-d36d95b17b95"));

  rows = () => {
    throw new Error("down");
  };
  await assert.rejects(rateRows({ år: "2026" }));
});

test("a year's rates are by kommun", async () => {
  rows = () => [rate("EXEMPELKOMMUN", "ÖSTRA FÖRSAMLINGEN", "33.50", "32.42"), rate("EXEMPELKOMMUN", "VÄSTRA FÖRSAMLINGEN", "33.4", "32.42"), rate("ANNAN KOMMUN", "ENDA FÖRSAMLINGEN", "31.515", "30.62")];
  assert.deepEqual(await readRates(2026), {
    EXEMPELKOMMUN: [{ forsamling: "ÖSTRA FÖRSAMLINGEN", inkl: 33.5, exkl: 32.42 }, { forsamling: "VÄSTRA FÖRSAMLINGEN", inkl: 33.4, exkl: 32.42 }],
    "ANNAN KOMMUN": [{ forsamling: "ENDA FÖRSAMLINGEN", inkl: 31.515, exkl: 30.62 }],
  });
  assert.equal(requests[0]!.url.searchParams.get("år"), "2026");
});

test("what was read is kept for a week, and longer while there's nothing newer", async () => {
  let reads = 0;
  const read = async () => ({ n: ++reads });
  assert.deepEqual(await cached("thing", read), { n: 1 });
  assert.deepEqual(await cached("thing", read), { n: 1 });
  assert.deepEqual(Object.keys(JSON.parse(kept.get("skv_thing")!)), ["ts", "data"]);

  const age = (days: number) => kept.set("skv_thing", JSON.stringify({ ts: Date.now() - days * DAY_MS, data: { n: 1 } }));
  age(6.9);
  assert.deepEqual(await cached("thing", read), { n: 1 });
  age(7.1);
  assert.deepEqual(await cached("thing", async () => Promise.reject(new TypeError("offline"))), { n: 1 });
  assert.deepEqual(await cached("thing", read), { n: 2 });
  assert.deepEqual(await cached("thing", read), { n: 2 });

  // Nothing at all isn't kept, as it may only not be out yet.
  assert.deepEqual(await cached("nothing", async () => ({})), {});
  assert.equal(kept.has("skv_nothing"), false);
  await assert.rejects(cached("never", async () => Promise.reject(new TypeError("offline"))), TypeError);
  kept.set("skv_broken", "{");
  assert.deepEqual(await cached("broken", read), { n: 3 });
});

test("the rates are this year's, or last year's until they're out", async () => {
  const year = new Date().getFullYear();
  rows = (query) => (query.get("år") === `${year}` ? [] : [rate("EXEMPELKOMMUN", "ÖSTRA FÖRSAMLINGEN", "33.50", "32.42")]);
  const last = { year: year - 1, rates: { EXEMPELKOMMUN: [{ forsamling: "ÖSTRA FÖRSAMLINGEN", inkl: 33.5, exkl: 32.42 }] } };
  assert.deepEqual(await latestRates(), last);
  assert.deepEqual([...kept.keys()], [`skv_kommuner_${year - 1}`]);

  // The next time, only this year's are asked for again.
  requests.length = 0;
  assert.deepEqual(await latestRates(), last);
  assert.deepEqual(requests.map((r) => r.url.searchParams.get("år")), [`${year}`]);

  rows = () => [rate("EXEMPELKOMMUN", "ÖSTRA FÖRSAMLINGEN", "33.60", "32.52")];
  assert.deepEqual(await latestRates(), { year, rates: { EXEMPELKOMMUN: [{ forsamling: "ÖSTRA FÖRSAMLINGEN", inkl: 33.6, exkl: 32.52 }] } });

  kept.clear();
  offline = true;
  await assert.rejects(latestRates(), TypeError);
  offline = false;
  rows = () => [];
  await assert.rejects(latestRates(), /no rates/);
});

test("a rate has the tax table of its whole number, and half a percent goes down", () => {
  // Skatteverket: "32:50 = tabell 32" and "32:51 = tabell 33".
  assert.deepEqual([32.5, 32.51].map(tableNumberOf), [32, 33]);
  assert.deepEqual([31.49, 31.5, 31.51, 32, 32.49].map(tableNumberOf), [31, 31, 32, 32, 32]);
  // With the burial fee a rate has three decimals.
  assert.deepEqual([31.499, 31.501, 32.983, 30.013].map(tableNumberOf), [31, 32, 33, 30]);
  // A sum of parts that should be 31,50 and is a hair above it, 31.500000000000004, is 31,50.
  assert.equal(tableNumberOf(19 + 11.24 + 0.25 + 1.01), 31);
});
