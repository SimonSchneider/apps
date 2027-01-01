// The files in testdata are excerpts of what the websites answered in December
// 2026, with everything unused left out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COOP_IMAGES, parseBranches, parseOffers as parseCoop, parseStore, smallImage } from "../offers/coop.ts";
import { parseFront, parseOffers as parseLidl } from "../offers/lidl.ts";
import { parseCompare } from "../offers/text.ts";

const testdata = (name: string) => readFileSync(new URL(`../../internal/offers/testdata/${name}`, import.meta.url), "utf8");

/** Without what's undefined, as in JSON. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("Coop's offers", () => {
  const [from, to] = ["2026-12-21", "2026-12-27"];
  assert.deepEqual(plain(parseCoop(testdata("coop-offers.json"))), [
    // The cutting board is at its regular price.
    { id: "1617-47034-1000636", name: "Svenskt smör", brand: "Sverige/Arla", size: "500 g", deal: "45 kr/st", price: 45, count: 1, unit: "st", compare: 90, comparePer: "kg", member: true, limit: "Max 2 st/hushåll", image: "https://res.cloudinary.com/coopsverige/image/upload/c_fit,w_200,h_200,f_auto,q_auto/v1779702317/cloud/688012.png", from, to },
    { id: "1617-37966-1150372", name: "Sill i glas", brand: "Abba", size: "220-245 g", deal: "3 för 49 kr", price: 49, count: 3, unit: "st", member: true, from, to },
    { id: "1617-47398-1081363", name: "Vitkål", brand: "Sverige/Tyskland", deal: "10 kr/kg", price: 10, count: 1, unit: "kg", compare: 10, comparePer: "kg", from, to },
  ]);
  const others = `{"sortingGroups":[{"offers":[
    {"id":"1","priceInformation":{"discountValue":30,"unit":"st","termStyle":"Percentage Off","quantity":1},"content":{"title":"Lego"}},
    {"id":"2","priceInformation":{"discountValue":30,"unit":"K02","termStyle":"Discount Price","quantity":3},"content":{"title":"Julpapper"}}]}]}`;
  assert.deepEqual(plain(parseCoop(others)), [{ id: "1", name: "Lego", deal: "30 % rabatt" }, { id: "2", name: "Julpapper", deal: "3 för 30 kr", price: 30, count: 3, unit: "st" }]);
  assert.throws(() => parseCoop(`{"sortingGroups":[{"offers":[{"id":"1","content":{"title":"Smör"}}]}]}`), "an offer without a price should be an error");
});

test("Coop's stores", () => {
  const page = (number: number, url = "https://external.api.coop.se/dke/offers/") => `"ledgerAccountNumber":${number},"dkeUrl":"${url}","dkeKey":"abc"`;
  assert.deepEqual(parseStore(page(242000)), { address: "https://external.api.coop.se/dke/offers/sorting-groups/242000?api-version=v3&clustered=true&grouped=true", key: "abc" });
  assert.match(parseStore(page(16252)).address, /\/sorting-groups\/016252\?/);
  assert.throws(() => parseStore(page(242000, "https://elsewhere.example/")), "the key belongs at Coop only");
  const branches = parseBranches(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>https://www.coop.se/butiker-erbjudanden/</loc></url>
    <url><loc>https://www.coop.se/butiker-erbjudanden/stora-coop/stora-coop-boden/</loc></url>
    <url><loc>https://www.coop.se/medlem/</loc></url></urlset>`);
  assert.deepEqual(branches, [{ id: "stora-coop/stora-coop-boden", name: "Stora Coop Boden", place: "" }]);
  for (const address of ["", "//elsewhere.example/a.png", "http://res.cloudinary.com/coopsverige/image/upload/a.png", COOP_IMAGES]) assert.equal(smallImage(address), undefined, address);
});

test("Lidl's offers", () => {
  const [from, to] = ["2026-12-21", "2026-12-27"];
  const next = { from: "2026-12-28", to: "2027-01-03" };
  assert.deepEqual(plain(parseLidl(testdata("lidl-page.html"))), [
    // The hand mixer isn't food.
    { id: "11215460-2026-12-21", name: "Blandfärs", brand: "MATRIKET", size: "Ca 1 – 1,8 kg", deal: "89,90 kr/kg", price: 89.9, count: 1, unit: "kg", compare: 89.9, comparePer: "kg", regular: 107.9, member: true, limit: "Kupong i Lidl Plus", image: "https://www.lidl.se/assets/gcpe99674e0bb924b0caeef641d58a5c87a.png", from, to },
    { id: "11214190-2026-12-21", name: "Kycklingköttbullar", brand: "MATRIKET", size: "350 g", deal: "2 för 45 kr", price: 45, count: 2, unit: "st", compare: 64.29, comparePer: "kg", member: true, from, to },
    { id: "11151055-2026-12-28", name: "Gurka", deal: "8,90 kr/st", price: 8.9, count: 1, unit: "st", regular: 14.9, member: true, ...next },
    { id: "11029624-2026-12-28", name: "Vitlök", size: "250 g", deal: "14,90 kr/st", price: 14.9, count: 1, unit: "st", compare: 59.6, comparePer: "kg", regular: 19.9, ...next },
  ]);
  const front = `<a href="/c/store/mandag-soendag/a1"><a href="/c/store/mandag-soendag/a1"><a href="/c/store/sport-fritid/a2"><a href="/c/recept/s3">`;
  assert.deepEqual(parseFront(front), ["/c/store/mandag-soendag/a1"]);
});

test("prices to compare by", () => {
  const cases: [string, number?, string?][] = [
    ["90kr/kg.", 90, "kg"], ["1,67/st.", 1.67, "st"], ["6kr/liter.", 6, "l"], ["1 049,50 kr/kg", 1049.5, "kg"], ["332,92 kr/kg utan spad", 332.92, "kg"],
    ["66,67-74,24/kg."], ["105,00– 140,00 kr/kg"], ["Jmfrpris, 31,25-41,67/kg"], [""],
  ];
  for (const [text, price, per] of cases) assert.deepEqual(plain(parseCompare(text) ?? {}), price === undefined ? {} : { compare: price, comparePer: per }, text);
});
