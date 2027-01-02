import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { data } from "../src/data.ts";
import { addBox, addressOf, blocksOf, boxesOf, mentions, occasionsOf, photosIn, readAddress, readGuide, saveText, setTick, startOver, stepsOf, tickId, withItsOwn, withText, type Guide } from "../src/guides.ts";

let users = 0;

async function cottage() {
  const user = `guide-user-${++users}`;
  const store = await Store.open(user, await Storage.open(data, user));
  const property = store.createRoot("property", { name: "The cottage" });
  const id = store.create("guide", property, { name: "Closing for winter", createdAt: 1 });
  const guide = () => store.get("guide", id)!;
  const reading = () => readGuide(store, guide());
  return { store, property, guide, reading, done: () => reading().boxes.map((box) => box.done) };
}

/** A guide with three things to do, under a heading. */
async function winter() {
  const all = await cottage();
  saveText(all.store, all.guide(), "## Water\n- [ ] Empty the fridge\n- [ ] Close the valve\n- [ ] Stop the pump");
  return all;
}

test("a box is known by the words next to it, however they're marked", () => {
  const keys = (text: string) => boxesOf(blocksOf(text));
  assert.deepEqual(keys("- [ ] Close  the **Valve**\n- not a box\n  - [x] Open [the taps](thing:1)\n\n1. [ ] Lock up"), ["close the valve", "open the taps", "lock up"]);
  // Two that say the same are told apart by which comes first.
  assert.deepEqual(keys("- [ ] Lock\n- [ ] Unlock\n- [ ] lock\n- [ ] Lock"), ["lock", "unlock", "lock #2", "lock #3"]);
  assert.deepEqual(keys("- [ ]\n- [ ] ![the plate](file:1)"), ["", "the plate"]);
  // And its id follows from the guide and those, so that two devices tick the same one.
  assert.equal(tickId("guide-1", "lock"), tickId("guide-1", "lock"));
  assert.notEqual(tickId("guide-1", "lock"), tickId("guide-2", "lock"));
  assert.notEqual(tickId("guide-1", "lock"), tickId("guide-1", "lock #2"));
  assert.match(tickId(crypto.randomUUID(), "x".repeat(200)), /^[A-Za-z0-9_-]{8,64}$/);
});

test("a round is ticked off, and starting over can be taken back", async () => {
  const { store, guide, done } = await winter();
  const [fridge, valve, pump] = readGuide(store, guide()).boxes.map((box) => box.key) as [string, string, string];
  setTick(store, guide(), fridge, true, 100);
  setTick(store, guide(), valve, true, 200);
  setTick(store, guide(), valve, true, 300); // again changes nothing
  assert.deepEqual(store.all("tick").map((tick) => tick.doneAt).sort(), [100, 200]);
  assert.deepEqual(done(), [true, true, false]);
  setTick(store, guide(), fridge, false);
  setTick(store, guide(), pump, false); // which it wasn't
  assert.deepEqual(done(), [false, true, false]);
  // Ticking isn't writing.
  assert.equal(guide().text, "## Water\n- [ ] Empty the fridge\n- [ ] Close the valve\n- [ ] Stop the pump");

  const undo = startOver(store, guide());
  assert.deepEqual(done(), [false, false, false]);
  // Someone ticked one meanwhile, which stays as they left it.
  setTick(store, guide(), pump, true, 400);
  undo();
  assert.deepEqual(done(), [false, true, true]);
});

test("a tick stays with its line when the text around it changes, and not with other words", async () => {
  const { store, guide, done } = await winter();
  setTick(store, guide(), "close the valve", true, 100);
  saveText(store, guide(), "Before the frost.\n\n## Water\n- [ ] Stop the pump\n- [ ] **Close** the [valve](thing:1)\n\n## Indoors\n- [ ] Empty the fridge\n- [ ] Lock the door");
  assert.deepEqual(done(), [false, true, false, false]);
  saveText(store, guide(), "- [ ] Close the main valve\n- [ ] Stop the pump");
  assert.deepEqual(done(), [false, false]);
  // Another guide's boxes are its own, whatever they say.
  const other = store.get("guide", store.create("guide", guide().scope, { name: "Opening", text: "- [ ] Close the valve", createdAt: 2 }))!;
  saveText(store, guide(), "- [ ] Close the valve");
  assert.deepEqual([done(), readGuide(store, other).boxes.map((box) => box.done)], [[true], [false]]);
});

test("a step is added at the end of what's written", async () => {
  const { store, guide, reading } = await cottage();
  assert.ok(addBox(store, guide(), "  Empty\nthe fridge "));
  assert.ok(addBox(store, guide(), "Close the valve"));
  assert.equal(guide().text, "- [ ] Empty the fridge\n- [ ] Close the valve");
  saveText(store, guide(), `${guide().text}\n\nThen leave.\n`);
  assert.ok(addBox(store, guide(), "Lock the door"));
  assert.equal(guide().text, "- [ ] Empty the fridge\n- [ ] Close the valve\n\nThen leave.\n\n- [ ] Lock the door");
  assert.equal(reading().boxes.length, 3);
  // There's an end to how much a guide holds.
  saveText(store, guide(), "x".repeat(29_990));
  assert.equal(addBox(store, guide(), "One thing too many"), false);
  assert.equal(guide().text.length, 29_990);
});

test("what two people write at the same time is both there", async () => {
  const { store, guide } = await winter();
  const began = guide();
  saveText(store, began, began.text.replace("Empty the fridge", "Empty the fridge and the freezer"));
  saveText(store, began, `${began.text}\n- [ ] Lock the door`);
  assert.equal(guide().text, "## Water\n- [ ] Empty the fridge and the freezer\n- [ ] Close the valve\n- [ ] Stop the pump\n- [ ] Lock the door");
});

test("a guide from before guides had a text reads as its steps, and gets a text when it's changed", async () => {
  const { store, property, guide, reading, done } = await cottage();
  const hall = store.create("place", property, { name: "Hall", createdAt: 1 });
  const pump = store.create("thing", property, { name: "Heat [pump]", place: hall, createdAt: 2 });
  store.create("step", property, { guide: guide().id, position: 2, text: "Lock the door.\n\n- The key goes to the neighbour\n1. Or under the pot\n# Really", about: hall, doneAt: 30 });
  store.create("step", property, { guide: guide().id, position: 0, text: "Empty the fridge" });
  store.create("step", property, { guide: guide().id, position: 1, text: "Set the heat pump to 8°", about: pump, doneAt: 20 });
  store.create("step", property, { guide: guide().id, position: 3, text: "Tell the neighbour", about: "gone" });
  const text = [
    "- [ ] Empty the fridge",
    "- [ ] Set the heat pump to 8°",
    `  [Heat pump](thing:${pump})`,
    "- [ ] Lock the door.",
    "  \\- The key goes to the neighbour",
    "  1\\. Or under the pot",
    "  \\# Really",
    `  [Hall](place:${hall})`,
    "- [ ] Tell the neighbour",
  ].join("\n");
  assert.equal(reading().text, text);
  assert.deepEqual(reading().boxes.map((box) => box.key), ["empty the fridge", "set the heat pump to 8° heat pump", "lock the door. - the key goes to the neighbour 1. or under the pot # really hall", "tell the neighbour"]);
  assert.deepEqual(done(), [false, true, true, false]);
  // Reading it changes nothing.
  assert.equal(guide().text, "");
  assert.equal(store.all("tick").length, 0);

  // Ticking does, and what was done stays done.
  setTick(store, guide(), "empty the fridge", true, 40);
  assert.equal(guide().text, text);
  assert.deepEqual(done(), [true, true, true, false]);
  assert.deepEqual(store.all("tick").map((tick) => tick.doneAt).sort(), [20, 30, 40]);
  assert.deepEqual(stepsOf(store.all("step", property), guide().id), []);
  assert.equal(withText(store, guide()), guide());
});

test("a guide without steps or text is empty, and writing in it needs no steps", async () => {
  const { store, guide, reading } = await cottage();
  assert.deepEqual(reading(), { text: "", blocks: [], boxes: [] });
  assert.equal(withText(store, guide()), guide());
  saveText(store, guide(), "Just leave.");
  assert.deepEqual(reading().boxes, []);
});

test("a text's links and photos say what they're to", async () => {
  assert.deepEqual(readAddress(addressOf("thing", "abc")), { kind: "thing", id: "abc" });
  assert.deepEqual(readAddress("file:abc"), { kind: "file", id: "abc" });
  for (const other of ["step:abc", "thing:", "thing", "thing:a:b", "https://example.com", ""]) assert.equal(readAddress(other), undefined, other);
  const text = "See [the pump](thing:t1) and ![the plate](file:f1).\n\n- [ ] ![](file:f2)\n- ![not one](https://example.com/a.jpg) ![nor this](thing:t1)";
  assert.deepEqual(photosIn(text), ["f1", "f2"]);
  assert.ok(mentions({ text } as Guide, "t1"));
  assert.ok(!mentions({ text } as Guide, "t"));
  assert.ok(!mentions({ text } as Guide, "1"));
});

test("a photo that's taken out of the text is gone, and one that stays isn't", async () => {
  const { store, property, guide } = await cottage();
  const photo = (about: string) => store.create("file", property, { about, upload: crypto.randomUUID(), format: "image/jpeg", createdAt: 1 });
  const [valve, pump, unsaved, ofTheHall] = [photo(guide().id), photo(guide().id), photo(guide().id), photo("hall")];
  saveText(store, guide(), `![the valve](file:${valve})\n![the pump](file:${pump})\n![](file:${ofTheHall})`);
  const left = () => store.all("file", property).map((file) => file.id).sort();
  assert.deepEqual(left(), [valve, pump, unsaved, ofTheHall].sort());
  // One was put in while writing and taken out again, one was there and is taken out.
  saveText(store, guide(), `Only ![the pump](file:${pump})`, [unsaved]);
  // The hall's photo was never the guide's to delete.
  assert.deepEqual(left(), [pump, ofTheHall].sort());
  // Cancelling is saving the text as it was.
  const more = photo(guide().id);
  saveText(store, guide(), guide().text, [more]);
  assert.deepEqual(left(), [pump, ofTheHall].sort());
});

test("a guide is deleted with what's only there for it, and comes back with it", async () => {
  const { store, property, guide } = await winter();
  setTick(store, guide(), "close the valve", true, 100);
  const photo = store.create("file", property, { about: guide().id, upload: crypto.randomUUID(), format: "image/jpeg", createdAt: 1 });
  const other = store.create("guide", property, { name: "Opening", text: "- [ ] Close the valve", createdAt: 2 });
  setTick(store, store.get("guide", other)!, "close the valve", true, 200);
  const all = withItsOwn(store, guide());
  assert.deepEqual(all.map((row) => row.type), ["tick", "file", "guide"]);
  assert.deepEqual(all.map((row) => row.id).slice(1), [photo, guide().id]);
});

test("occasions are listed once, however they were typed", () => {
  const guide = (occasion: string) => ({ occasion }) as Guide;
  assert.deepEqual(occasionsOf([guide("Winter"), guide(" winter "), guide(""), guide("Arriving"), guide("Ärenden")], "sv"), ["Arriving", "Winter", "Ärenden"]);
});
