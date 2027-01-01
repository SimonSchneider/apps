import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY, HOUR, MINUTE } from "../../../../server/store.ts";
import type { Offer } from "../../web/src/offers/offers.ts";
import { saveFeed } from "../offers/feeds.ts";
import { PER_STEP, PRICES_LIFE, ROWS_PER_NAME, SPARE_ROWS, UNKNOWN_OFFERS } from "../offers/prices.ts";
import { drained, due, PAGE, Primat, PRODUCTS, toOffer } from "../offers/primat.ts";
import { CHECK_EVERY, RETRY_FAILED, RETRY_REFUSED, type Source } from "../offers/service.ts";
import { Host } from "./host.ts";

const primat = new Primat("key");
const [hemkop, ica] = primat.chains() as [Source, Source];
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

/** A site that answers in the shape that Primat's OpenAPI contract describes. The products and prices are made up. */
function pretend(sources: Source[] = [], at = "2000-01-01T00:00:00Z") {
  const site = { log: [] as string[], status: 200, rows: 0, day: 0, /** On the first page of prices. */ note: "" };
  const stores = [
    { chain: "hemkop", store_id: "1", name: "Hemköp Torget", city: "Lund", available: true },
    { chain: "hemkop", store_id: "2", name: "Hemköp Stängd", city: null, available: false },
    { chain: "ica", store_id: "3", name: "ICA Hamnen", city: "Malmö", available: true },
  ];
  const pages = [
    [
      { product_id: "a", name: "Smör", brand: "Gården", amount: 500, unit: "g", price: 60, offer_price: 45, offer_normal_price: 60, member_price: 45, offer_label: "Max 2 köp", offer_valid_until: "2026-12-27T22:59:59Z" },
      { product_id: "b", name: "Kaffe", amount: 450, unit: "g", offer_price: 50, offer_normal_price: null, multi_price: 50, multi_count: 2 },
    ],
    [
      { product_id: "c", name: "Te", offer_price: 20, offer_label: "Gäller endast online" },
      { product_id: "d", name: "Gurka", amount: null, unit: null, offer_price: 12.5, offer_label: null },
    ],
  ];
  const kg = (price: number) => ({ price, unit: "kg" });
  const products = [
    { name: "Smör 500g", prices: { regular: 45, comparison: kg(90), offer: { normal_price: 60 } } },
    { name: "Bregott", amount: 500, unit: "g", prices: { regular: 50, comparison: kg(100), offer: null } },
    { name: "Smör extrapris", prices: { regular: 30, comparison: kg(60), offer: { normal_price: null } } },
    { name: "Smör i burk 125g", amount: 79, unit: "g", prices: { regular: 20, comparison: kg(430.63), offer: { normal_price: 34.02 } } },
    { name: "Smör i bit", amount: 500, unit: "g", sold_by_weight: true, prices: { regular: 50, comparison: kg(100), offer: null } },
    { name: "Snöre", prices: { regular: 10, comparison: { price: 1, unit: "m" }, offer: null } },
    { name: "Okänt", prices: { regular: 10, comparison: null, offer: null } },
  ];
  const campaign = [{ name: "Kampanj", prices: { regular: 45, comparison: kg(90), offer: { normal_price: null } } }];
  const host = new Host(
    at,
    async (address, { headers }) => {
      const { pathname, search, searchParams } = new URL(address);
      const today = Math.floor(host.now / DAY);
      if (today !== site.day) Object.assign(site, { day: today, rows: 0 });
      if (pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /?q=");
      if (pathname === "/api/v3/me") return Response.json({ plan: { rows_per_day: 2000, rows_left_today: 2000 - site.rows } });
      site.log.push(pathname + search);
      if (new Headers(headers).get("Authorization") !== "Bearer key") return new Response("", { status: 401 });
      if (site.status !== 200) return new Response("", { status: site.status });
      if (pathname === "/api/v3/stores") return Response.json({ data: stores });
      if (pathname === "/api/v3/prices") return Response.json(searchParams.has("cursor") ? { next_cursor: null, data: pages[1] } : { note: site.note, next_cursor: "x", data: pages[0] });
      site.rows += PRODUCTS;
      return Response.json({ data: searchParams.get("q") === "kampanj" ? campaign : products });
    },
    sources,
    primat,
  );
  return { site, host, service: host.service };
}

test("offers of a store", async () => {
  const { host } = pretend();
  assert.deepEqual(await hemkop.branches(host.client), [{ id: "1", name: "Hemköp Torget", place: "Lund" }]);
  assert.deepEqual(plain(await hemkop.offers(host.client, "1")), [
    { id: "a", name: "Smör", brand: "Gården", size: "500 g", deal: "45 kr/st", price: 45, count: 1, unit: "st", compare: 90, comparePer: "kg", regular: 60, member: true, limit: "Max 2 köp", to: "2026-12-27" },
    { id: "b", name: "Kaffe", size: "450 g", deal: "2 för 100 kr", price: 100, count: 2, unit: "st", compare: 111.11, comparePer: "kg" },
    { id: "d", name: "Gurka", deal: "12,50 kr/st", price: 12.5, count: 1, unit: "st" },
  ]);
});

// The rows have the shape and the numbers of real ones, with other products.
test("all kinds of deals", () => {
  const cases: [Parameters<typeof toOffer>[0], Partial<Offer>][] = [
    [
      { amount: 100, unit: "g", member_price: 15, multi_price: 19.5, multi_count: 2, offer_price: 15, offer_normal_price: 25, offer_label: "Klubbpris, 15,00, Max 3 köp" },
      { deal: "15 kr/st", price: 15, count: 1, unit: "st", member: true, limit: "Max 3 köp", size: "100 g", compare: 150, comparePer: "kg", regular: 25 },
    ],
    [
      { amount: 500, unit: "g", member_multi_price: 12.5, member_multi_count: 2, offer_price: 12.5, offer_normal_price: 16.04 },
      { deal: "2 för 25 kr", price: 25, count: 2, unit: "st", member: true, size: "500 g", compare: 25, comparePer: "kg", regular: 16.04 },
    ],
    [
      { amount: 275, unit: "g", multi_price: 16, multi_count: 2, offer_price: 16, offer_normal_price: 20.63, category: "Skafferi > Majonnäs" },
      { deal: "2 för 32 kr", price: 32, count: 2, unit: "st", size: "275 g", compare: 58.18, comparePer: "kg", regular: 20.63, category: "Skafferi" },
    ],
    [
      { amount: 160, unit: "g", sold_by_weight: true, offer_price: 4, offer_normal_price: 6.4, offer_label: "25 kr/kg" },
      { deal: "25 kr/kg", price: 25, count: 1, unit: "kg", compare: 25, comparePer: "kg", regular: 40 },
    ],
  ];
  for (const [row, want] of cases) assert.deepEqual(plain(toOffer({ product_id: "x", name: "X", ...row })), { id: "x", name: "X", ...want });
});

test("offers are read on Mondays and Thursdays", () => {
  for (const [read, want] of [
    ["2026-12-21T09:00:00Z", "2026-12-21T10:00:00Z"], // Monday, before eleven in Sweden
    ["2026-12-21T10:00:00Z", "2026-12-24T10:00:00Z"],
    ["2026-12-24T12:00:00Z", "2026-12-28T05:00:00Z"], // when last week's offers are over
  ] as const) {
    assert.equal(due(Date.parse(read)), Date.parse(want), read);
  }
});

test("prices are kept for months", async () => {
  const { site, host, service } = pretend();
  const ask = () => service.pricesOf(["smör", "../<b>"]);
  assert.deepEqual(ask(), {});
  await host.sleep(MINUTE);
  assert.deepEqual(ask()["smör"]!.products, [
    { name: "Smör 500g", compare: 120, comparePer: "kg" },
    { name: "Bregott", compare: 100, comparePer: "kg", pack: 50, packSize: 500 },
    { name: "Smör i burk 125g", compare: 462.94, comparePer: "kg", pack: 34.02, packSize: 125 },
    { name: "Smör i bit", compare: 100, comparePer: "kg" },
  ]);
  await host.sleep(PRICES_LIFE - HOUR);
  ask();
  await host.sleep(MINUTE);
  assert.equal(site.log.length, 1, "asked again too soon");
  await host.sleep(HOUR);
  assert.ok(ask()["smör"], "old prices should stay until there are new ones");
  await host.sleep(MINUTE);
  assert.equal(site.log.length, 2, "old prices weren't read again");
});

test("prices are from chosen stores", async () => {
  const { site, host, service } = pretend([hemkop, ica]);
  await host.choose(["hemkop", "1"], ["ica", "made up"]);
  await host.sleep(CHECK_EVERY + MINUTE); // reads the branches
  service.pricesOf(["smör"]);
  await host.sleep(MINUTE);
  assert.equal(site.log.at(-1), "/api/v3/products?limit=10&q=sm%C3%B6r&stores=hemkop%3A1");
});

test("a campaign's prices aren't kept as ordinary ones", async () => {
  const { site, host, service } = pretend();
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(service.pricesOf(["kampanj"]), {});
    await host.sleep(RETRY_REFUSED + HOUR);
  }
  assert.equal(site.log.length, 2, "should try again the next day");
});

test("prices only use what offers leave", async () => {
  const { site, host, service } = pretend();
  const names = Array.from({ length: 200 }, (_, i) => `vara ${i}`);
  service.pricesOf(names);
  await host.sleep(23 * HOUR);
  // It stops somewhere in the last two names' worth above the spare rows.
  const rows = site.log.length * PRODUCTS;
  assert.ok(rows <= 2000 - SPARE_ROWS && rows >= 2000 - SPARE_ROWS - 2 * ROWS_PER_NAME, `rows on the first day: ${rows}`);
  assert.match(site.log[0]!, /vara\+0/, "not in the order asked for");
  await host.sleep(3 * HOUR);
  assert.equal(site.log.length, names.length);
  Object.assign(site, { status: 429, log: [] });
  service.pricesOf(["en till"]);
  await host.sleep(RETRY_FAILED - HOUR);
  service.pricesOf(["två till"]);
  await host.sleep(MINUTE);
  assert.equal(site.log.length, 1, "asked again after being refused");
});

test("rows are kept for offers", async () => {
  const { host, service } = pretend([hemkop, ica]);
  await host.choose(["ica", "3"]);
  const rows = (at: string) => service.prices!.rowsForOffers(Date.parse(at));
  assert.equal(rows("2026-12-24T06:00:00Z"), UNKNOWN_OFFERS);
  saveFeed(host.server.store, "ica", "3", [{}, {}, {}, {}], Date.parse("2026-12-21T12:00:00Z")); // a Monday
  assert.equal(rows("2026-12-22T06:00:00Z"), 0);
  assert.equal(rows("2026-12-24T06:00:00Z"), 5 + PAGE);
  assert.equal(rows("2026-12-28T04:00:00Z"), 2 * (5 + PAGE)); // a Monday, with two readings to come
  assert.equal(rows("2026-12-28T08:00:00Z"), 2 * (5 + PAGE));
  assert.equal(rows("2026-12-28T10:30:00Z"), 5 + PAGE);
});

test("new offers are read on Monday morning", async () => {
  // A Saturday, at 01:00 in Sweden.
  const { site, host } = pretend([hemkop]);
  site.note = "Hemköp's prices for the day are still to come";
  await host.choose(["hemkop", "1"]);
  const read = () => site.log.filter((r) => r.startsWith("/api/v3/prices") && !r.includes("limit=1&") && !r.includes("cursor")).length;
  await host.sleep(HOUR);
  assert.equal(read(), 1, "a store without any offers is read at once, whatever the note says");
  await host.sleep(2 * DAY + 5.5 * HOUR); // Monday 07:30
  assert.equal(read(), 1, "read last week's offers again");
  site.note = "";
  await host.sleep(HOUR / 2);
  assert.equal(read(), 2, "not read once they were there");
  site.note = "Another store has gone quiet";
  await host.sleep(2 * HOUR); // 10:00
  assert.equal(read(), 2, "read again too early");
  await host.sleep(2 * HOUR);
  assert.equal(read(), 3, "not read when complete");
});

test("tins are priced by the size in their name", () => {
  for (const [name, amount, unit, want] of [
    ["Ansjovis 125g", 79, "g", 0.632],
    ["ICA Ansjovis 100g", 65, "g", 0.65],
    ["Köttbullar 1kg", 1000, "g", 1],
    ["Tonfisk 3x80g", 240, "g", 1],
    ["Olivolja 5dl", 460, "g", 1],
    ["Proteinbar 55g", 1, "st", 1],
    ["Godis 100g", 10, "g", 1], // too little to be true
    ["Ansjovis", 79, "g", 1],
  ] as const) {
    assert.ok(Math.abs(drained(name, amount, unit) - want) < 0.001, name);
  }
});

test("steps read a few prices each", async () => {
  const { site, host, service } = pretend();
  const names = Array.from({ length: PER_STEP + 1 }, (_, i) => `vara ${i}`);
  service.pricesOf(names);
  assert.equal(host.asked, 1);
  assert.equal(await service.step(), 0);
  assert.equal(await service.step(), CHECK_EVERY);
  assert.equal(Object.keys(service.pricesOf(names)).length, names.length);
  Object.assign(site, { status: 429, log: [] });
  service.pricesOf(["ost"]);
  for (let i = 0; i < 3; i++) {
    await service.step();
    host.now += CHECK_EVERY;
  }
  assert.equal(site.log.length, 1, "asked again after being refused");
});
