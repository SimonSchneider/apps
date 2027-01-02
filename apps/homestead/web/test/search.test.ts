import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { data } from "../src/data.ts";
import { fromWords, pagesOf, toWords, WORDS_HEAD, type Page } from "../src/manuals.ts";
import { search, type Found } from "../src/search.ts";

const shown = (parts: { text: string; found: boolean }[] | undefined) => parts?.map((part) => (part.found ? `[${part.text}]` : part.text)).join("");
/** Short for what was found: each kind with its names, and what they say. */
const brief = (found: Found[]) => Object.fromEntries(found.map(({ kind, hits }) => [kind, hits.map((hit) => [shown(hit.title), hit.where, hit.day, shown(hit.says)].filter((x) => x !== undefined).join(" | "))]));
const page = (text: string): Page => ({ text, low: text.toLowerCase() });

async function cottage() {
  const store = await Store.open("search-user", await Storage.open(data, "search-user"));
  const property = store.createRoot("property", { name: "The cottage" });
  const house = store.create("place", property, { name: "Main house", kind: "building", note: "Built in 1921", createdAt: 1 });
  const hall = store.create("place", property, { name: "Hall", inside: house, kind: "room", createdAt: 2 });
  const pump = store.create("thing", property, { name: "Heat pump", place: hall, make: "Nibe", model: "F2040-8", serial: "0123", createdAt: 3 });
  store.create("thing", property, { name: "Mower", place: null, note: "Pump the tyres in spring", createdAt: 4 });
  store.create("fact", property, { about: pump, label: "Filter", value: "G4, 250 × 300 mm", createdAt: 5 });
  store.create("fact", property, { about: house, label: "Wall paint", value: "Falu red", createdAt: 6 });
  const guide = store.create("guide", property, { name: "Closing for winter", occasion: "Winter", about: house, createdAt: 7 });
  store.update(store.get("guide", guide)!, { text: `## Water\n- [ ] Set the [heat pump](thing:${pump}) to 8°\n- [ ] Close the valve` });
  const old = store.create("guide", property, { name: "Opening for spring", createdAt: 8 });
  store.create("step", property, { guide: old, position: 0, text: "Start the pump again", about: null, doneAt: null });
  const task = store.create("task", property, { name: "Change the filter", about: pump, note: "From the shop in the village", repeat: "months", interval: 3, createdOn: "2026-09-01", createdAt: 9 });
  store.create("record", property, { text: "Change the filter", about: pump, task, day: "2026-12-01", by: "Anna", note: "The old one was black", createdAt: 10 });
  store.create("record", property, { text: "Swept the chimney", about: house, day: "2026-10-03", by: "Sotaren", cost: 900, createdAt: 11 });
  store.create("contact", property, { name: "Karin Berg", role: "Plumber", phone: "070-123 45 67", about: pump, note: "Installed the pump", createdAt: 12 });
  const manual = store.create("file", property, { about: pump, upload: "upload-aaaa", name: "Nibe F2040", format: "application/pdf", createdAt: 13 });
  store.create("file", property, { about: pump, upload: "upload-bbbb", name: "The pump's rating plate", format: "image/jpeg", createdAt: 14 });
  const pages = new Map([[manual, ["Installation and care", "Clean the particle filter twice a year.", "Alarm 220 means high pressure. Rengör filtret och starta om värmepumpen.", "Alarm 230: call the installer.", "Alarm 240", "Alarm 250"].map(page)]]);
  const other = store.createRoot("property", { name: "The flat" });
  store.create("thing", other, { name: "Pump in the flat", place: null, createdAt: 1 });
  return { store, property, pump, manual, pages, find: (query: string) => search(store, property, query, pages) };
}

test("everything on the property is found by what it's called and what it says", async () => {
  const { find } = await cottage();
  assert.deepEqual(brief(find("pump")), {
    // Those that are called it come first, and what's about the pump is found too. The photo isn't, nor what's on another property.
    thing: ["Heat [pump] | Main house › Hall", "Mower | [Pump] the tyres in spring"],
    fact: ["Filter | Heat pump | G4, 250 × 300 mm"],
    guide: ["Closing for winter | Main house | Winter · Water · Set the heat [pump] to 8° · Close the valve", "Opening for spring | Start the [pump] again"],
    task: ["Change the filter | Heat pump"],
    record: ["Change the filter | Heat pump | 2026-12-01"],
    contact: ["Karin Berg | Heat pump | Plumber · 070-123 45 67 · Installed the [pump]"],
    manual: ["Nibe F2040 | Heat pump", "Nibe F2040 | Alarm 220 means high pressure. Rengör filtret och starta om värme[pump]en."],
  });
  assert.deepEqual(brief(find("FILTER")), {
    fact: ["[Filter] | Heat pump | G4, 250 × 300 mm"],
    task: ["Change the [filter] | Heat pump"],
    record: ["Change the [filter] | Heat pump | 2026-12-01"],
    manual: ["Nibe F2040 | Clean the particle [filter] twice a year."],
  });
  // Every word has to be there, in its name or in what it says.
  assert.deepEqual(brief(find("nibe f2040")), { thing: ["Heat pump | Main house › Hall | [Nibe] · [F2040]-8 · 0123"], manual: ["[Nibe] [F2040] | Heat pump"] });
  assert.deepEqual(brief(find("hall")), { place: ["[Hall] | Main house"], thing: ["Heat pump | Main house › Hall"] });
  // Where it is counts: the filter of the pump.
  assert.deepEqual(brief(find("pump filter g4")), { fact: ["[Filter] | Heat pump | [G4], 250 × 300 mm"] });
  assert.deepEqual(brief(find("falu")), { fact: ["Wall paint | Main house | [Falu] red"] });
  assert.deepEqual(brief(find("sotaren chimney")), { record: ["Swept the [chimney] | Main house | 2026-10-03 | [Sotaren]"] });
  assert.deepEqual(brief(find("valve winter")), { guide: ["Closing for [winter] | Main house | [Winter] · Water · Set the heat pump to 8° · Close the [valve]"] });
  assert.deepEqual(find("nothing-like-it"), []);
  assert.deepEqual(find("  "), []);
});

test("a manual's pages are found with its name, and open at the page", async () => {
  const { find, manual } = await cottage();
  const [found] = find("nibe alarm");
  assert.equal(found!.kind, "manual");
  // The first few pages, and how many more there are.
  assert.deepEqual(found!.hits.map((hit) => [hit.open, hit.page, shown(hit.says), hit.morePages]), [
    [{ kind: "manual", id: manual, page: 3 }, 3, "[Alarm] 220 means high pressure. Rengör filtret och starta om värmepumpen.", undefined],
    [{ kind: "manual", id: manual, page: 4 }, 4, "[Alarm] 230: call the installer.", undefined],
    [{ kind: "manual", id: manual, page: 5 }, 5, "[Alarm] 240", 1],
  ]);
  // So does what the manual is about.
  assert.deepEqual(find("heat 230")[0]!.hits.map((hit) => hit.page), [4]);
  // Its name alone isn't every page.
  assert.deepEqual(find("nibe").find((group) => group.kind === "manual")!.hits.map((hit) => hit.page), [undefined]);
});

test("what's good to know opens what it's about", async () => {
  const { find, pump } = await cottage();
  assert.deepEqual(find("g4")[0]!.hits[0]!.open, { kind: "thing", id: pump });
});

test("a manual's text is kept as pages, and read once", async () => {
  const words = toWords(["Installation\n and   care", "", "Alarm\f220"]);
  assert.equal(words, `${WORDS_HEAD}Installation and care\f\fAlarm 220`);
  assert.deepEqual(fromWords(words), ["Installation and care", "", "Alarm 220"]);
  assert.deepEqual(fromWords("<html>"), []);
  // What doesn't fit is left out from the end.
  assert.equal(fromWords(toWords(["a".repeat(2_999_999), "bcd", "e"])).map((page) => page.length).join(), "2999999,1,0");

  let reads = 0;
  const uploads = { read: async (id: string) => (reads++, id === "words-here" ? new Blob([words]) : undefined) };
  assert.equal(await pagesOf(uploads, { words: "" }), undefined);
  assert.equal(await pagesOf(uploads, { words: "words-elsewhere" }), undefined);
  assert.deepEqual(await pagesOf(uploads, { words: "words-here" }), [{ text: "Installation and care", low: "installation and care" }, { text: "", low: "" }, { text: "Alarm 220", low: "alarm 220" }]);
  await pagesOf(uploads, { words: "words-here" });
  assert.equal(reads, 2);
});
