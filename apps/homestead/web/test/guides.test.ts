import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { data } from "../src/data.ts";
import { addStep, isDone, moveStep, occasionsOf, startOver, stepsOf, tick, type Guide } from "../src/guides.ts";

let users = 0;

async function winter() {
  const user = `guide-user-${++users}`;
  const store = await Store.open(user, await Storage.open(data, user));
  const property = store.createRoot("property", { name: "The cottage" });
  const guide = store.get("guide", store.create("guide", property, { name: "Closing for winter", createdAt: 1 }))!;
  for (const text of ["Empty the fridge", "Close the valve", "Stop the pump"]) addStep(store, guide, text);
  const steps = () => stepsOf(store.all("step", property), guide.id);
  return { store, property, guide, steps, texts: () => steps().map((s) => s.text) };
}

test("steps are in the order they were added, and move one at a time", async () => {
  const { store, guide, steps, texts } = await winter();
  assert.deepEqual(texts(), ["Empty the fridge", "Close the valve", "Stop the pump"]);
  moveStep(store, guide, steps()[2]!, -1);
  assert.deepEqual(texts(), ["Empty the fridge", "Stop the pump", "Close the valve"]);
  moveStep(store, guide, steps()[0]!, 1);
  assert.deepEqual(texts(), ["Stop the pump", "Empty the fridge", "Close the valve"]);
  // At the ends there's nowhere to go.
  moveStep(store, guide, steps()[0]!, -1);
  moveStep(store, guide, steps()[2]!, 1);
  assert.deepEqual(texts(), ["Stop the pump", "Empty the fridge", "Close the valve"]);
  addStep(store, guide, "Lock the door");
  assert.equal(texts().at(-1), "Lock the door");
});

test("a guide's steps are its own", async () => {
  const { store, property, guide, texts } = await winter();
  const other = store.get("guide", store.create("guide", property, { name: "Opening for spring", createdAt: 2 }))!;
  addStep(store, other, "Open the valve");
  assert.equal(texts().length, 3);
  assert.deepEqual(stepsOf(store.all("step", property), other.id).map((s) => s.text), ["Open the valve"]);
  assert.equal(guide.scope, property);
});

test("a round is ticked off, and starting over can be taken back", async () => {
  const { store, guide, steps } = await winter();
  tick(store, steps()[0]!, true, 100);
  tick(store, steps()[1]!, true, 200);
  tick(store, steps()[1]!, true, 300); // again changes nothing
  assert.deepEqual(steps().map((s) => s.doneAt), [100, 200, null]);
  tick(store, steps()[0]!, false);
  assert.deepEqual(steps().map(isDone), [false, true, false]);

  const undo = startOver(store, guide);
  assert.deepEqual(steps().map(isDone), [false, false, false]);
  // Someone ticked one meanwhile, which stays as they left it.
  tick(store, steps()[2]!, true, 400);
  undo();
  assert.deepEqual(steps().map((s) => s.doneAt), [null, 200, 400]);
});

test("occasions are listed once, however they were typed", () => {
  const guide = (occasion: string) => ({ occasion }) as Guide;
  assert.deepEqual(occasionsOf([guide("Winter"), guide(" winter "), guide(""), guide("Arriving"), guide("Ärenden")], "sv"), ["Arriving", "Winter", "Ärenden"]);
});
