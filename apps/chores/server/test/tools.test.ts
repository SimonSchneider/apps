import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvite, createInvite } from "../../../../server/sharing.ts";
import { VIEWER } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { add } from "../../web/src/days.ts";
import { app } from "../app.ts";

interface Chore {
  id: string;
  name: string;
  due?: string;
  repeats: string;
  times_left?: number;
  times_done: number;
  last_done?: string;
  last_done_by?: string;
}

const LIST = "list-list-1";
const today = new Date().toISOString().slice(0, 10);

async function home() {
  const server = start(app);
  const anna = new Person(app, server, "Anna");
  await anna.sync(anna.write("list", LIST, LIST, { name: "Home" }));
  const set = (args: object) => anna.use<Chore>("set_chore", args);
  const make = (args: object) => set({ list: LIST, today, ...args });
  const list = async (args: object = {}, who = anna) => (await who.use<{ chores: Chore[] }>("list_chores", args)).chores;
  return { server, anna, set, make, list };
}

test("an agent adds chores that repeat in every way", async () => {
  const { make, list } = await home();
  const cases: [object, string][] = [
    [{ days_between: 18 }, "Every 2 weeks and 4 days, so 18 days"],
    [{ weekdays: ["Thursday", "Monday"] }, "Every Monday and Thursday"],
    [{ day_of_month: 31 }, "On day 31 of every month"],
    [{ day_of_year: "12-24" }, "Every year on 24 December"],
    [{ once_on: "2030-01-02" }, "Once"],
  ];
  for (const [when, said] of cases) assert.equal((await make({ name: said, ...when })).repeats, said);
  const all = await list();
  assert.equal(all.length, 5);
  assert.deepEqual(all.map((c) => c.due), all.map((c) => c.due).sort());
  assert.deepEqual((await list({ due_by: today })).filter((c) => c.repeats.startsWith("Every 2")).map((c) => c.due), [today]);
  for (const [args, why] of [
    [{ name: "x" }, /Say when/],
    [{ name: " ", days_between: 1 }, /needs a name/],
    [{ name: "x", days_between: 1, day_of_month: 1 }, /only one of days_between and day_of_month/],
    [{ name: "x", once_on: "2027-02-30" }, /no such day/],
    [{ name: "x", day_of_year: "13-01" }, /no such day/],
    [{ name: "x", once_on: today, times_left: 2 }, /only for a chore that repeats/],
    [{ name: "x", days_between: 1, link: "javascript:alert(1)" }, /link/],
    [{ name: "x", days_between: 1, list: "another-list" }, /which list/],
  ] as const) await assert.rejects(make(args), why);
  assert.equal((await list()).length, 5);
});

test("an agent does, moves and changes a chore", async () => {
  const { anna, set, make, list } = await home();
  const { id } = await make({ name: "Bins", days_between: 7, times_left: 3 });
  const use = (tool: string, args: object = {}) => anna.use<Chore>(tool, { chore: id, ...args });

  assert.equal((await use("move_chore", { day: add(today, 2) })).due, add(today, 2));
  const done = await use("complete_chore", { day: today });
  assert.deepEqual([done.due, done.last_done, done.last_done_by, done.times_done, done.times_left], [add(today, 7), today, "Anna", 1, 2]);
  assert.deepEqual(await use("complete_chore", { day: today }), done);
  assert.deepEqual(await anna.use("list_done", { chore: id }), { total: 1, done: [{ day: today, chore: id, name: "Bins", list: "Home", by: "Anna" }] });

  // Only what's given changes.
  const changed = await set({ chore: id, days_between: 14 });
  assert.deepEqual([changed.name, changed.due, changed.times_left], ["Bins", add(today, 14), 2]);
  assert.deepEqual(await set({ chore: id, name: "All bins" }), { ...changed, name: "All bins" });
  assert.equal((await set({ chore: id, times_left: 0 })).times_left, undefined);

  await assert.rejects(use("complete_chore", { day: add(today, 2) }), /hasn't come/);
  await assert.rejects(use("move_chore", { day: add(today, -2) }), /is over/);
  await assert.rejects(use("undo_complete", { day: add(today, -1) }), /wasn't done/);
  assert.deepEqual((await use("undo_complete", { day: today })).times_done, 0);
  assert.equal((await use("complete_chore", { day: today })).times_done, 1);

  const once = await make({ name: "Shelf", once_on: today });
  assert.equal((await anna.use<Chore>("complete_chore", { chore: once.id, day: today })).due, undefined);
  await assert.rejects(anna.use("move_chore", { chore: once.id, day: today }), /nothing left/);
  assert.deepEqual([(await list()).length, (await list({ finished: true })).length], [1, 2]);

  await use("delete_chore");
  await assert.rejects(use("complete_chore", { day: today }), /no such chore/);
});

test("an agent can do what its user can", async () => {
  const { server, anna, make, list } = await home();
  const { id } = await make({ name: "Bins", days_between: 7 });
  const [bert, eve] = [new Person(app, server, "Bert"), new Person(app, server, "Eve")];
  acceptInvite(server.store, bert.id, createInvite(server.store, anna.id, LIST, VIEWER));
  assert.deepEqual((await bert.use<{ lists: object[] }>("list_chores")).lists, [{ id: LIST, name: "Home", read_only: true }]);
  assert.equal((await list({}, bert)).length, 1);
  for (const [tool, args] of [["complete_chore", { day: today }], ["move_chore", { day: today }], ["set_chore", { name: "x" }], ["delete_chore", {}]] as const) {
    await assert.rejects(bert.use(tool, { chore: id, ...args }), /not change it/);
    await assert.rejects(eve.use(tool, { chore: id, ...args }), /no such chore/);
  }
  assert.deepEqual(await eve.use("list_chores"), { lists: [], chores: [] });
  await assert.rejects(eve.use("list_done", { list: LIST }), /no such list/);
});
