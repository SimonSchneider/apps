import assert from "node:assert/strict";
import { test } from "node:test";
import { add, addMonths } from "platform/days.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

interface Task {
  id: string;
  name: string;
  due?: string;
  moved_from?: string;
  repeats: object | false;
  last_done?: string;
  last_done_by?: string;
  times_done: number;
  note?: string;
}
interface Entry {
  id: string;
  day: string;
  text: string;
  by?: string;
  cost?: number;
}

const today = new Date().toISOString().slice(0, 10);

async function home() {
  const anna = new Person(app, start(app), "Anna");
  const { id: property } = await anna.use<{ id: string }>("set_property", { name: "The cottage", currency: "EUR" });
  const use = <T>(tool: string, args: object = {}) => anna.use<T>(tool, { property, ...args });
  const { places } = await use<{ places: { id: string }[] }>("set_places", { places: [{ name: "House" }, { name: "Barn" }] });
  const { things } = await use<{ things: { id: string }[] }>("set_things", { things: [{ name: "Stove", place: places[0]!.id }] });
  const set = async (...tasks: object[]) => (await use<{ tasks: Task[] }>("set_tasks", { today, tasks })).tasks;
  const list = async (args: object = {}) => (await use<{ tasks: Task[] }>("list_tasks", args)).tasks;
  const log = (args: object = {}) => use<{ total: number; currency: string; years: { year: string; entries: number; cost?: number }[]; log: Entry[] }>("read_log", args);
  return { anna, property, use, set, list, log, house: places[0]!.id, barn: places[1]!.id, stove: things[0]!.id };
}

test("an agent adds tasks that repeat in every way, and reads them back as it said it", async () => {
  const { set, list, house, barn, stove } = await home();
  const ways = [{ days_between: 14 }, { months_between: 12 }, { weekdays: ["Monday", "Thursday"] }, { day_of_month: 31 }, { day_of_year: "12-24" }];
  for (const way of ways) assert.deepEqual((await set({ name: "x", ...way }))[0]!.repeats, way);
  const [once] = await set({ name: "Shelf", once_on: "2030-01-02", about: barn });
  assert.deepEqual([once!.repeats, once!.due], [false, "2030-01-02"]);
  const first = add(today, 40);
  const [sweep] = await set({ name: "Sweep", months_between: 12, first_due: first, about: stove, note: "Call Karin" });
  assert.deepEqual([sweep!.due, sweep!.note], [first, "Call Karin"]);
  // What's about a place is also what's about the things in it.
  assert.deepEqual((await list({ within: house })).map((t) => t.name), ["Sweep"]);
  assert.deepEqual((await list({ within: barn })).map((t) => t.name), ["Shelf"]);
  assert.ok((await list({ due_by: today })).every((t) => t.due! <= today));
  for (const [args, why] of [
    [{ name: "x" }, /Say when/],
    [{ name: "x", days_between: 1, months_between: 1 }, /only one of/],
    [{ name: "x", once_on: "2030-02-30" }, /no such day/],
    [{ name: "x", day_of_month: 1, first_due: today }, /first_due is only/],
    [{ name: "x", days_between: 1, about: "no-such-id" }, /no place or thing/],
    [{ id: "no-such-id", name: "x" }, /no task/],
  ] as const) await assert.rejects(set({ name: "Not this either", days_between: 1 }, args), why);
  assert.equal((await list()).length, 7);
});

test("an agent says that a task is done, with what it cost, and it's due again", async () => {
  const { use, set, list, log, stove } = await home();
  const [{ id }] = (await set({ name: "Sweep", months_between: 12, about: stove })) as [Task];
  const moved = await use<Task>("move_task", { task: id, day: add(today, 3) });
  assert.deepEqual([moved.due, moved.moved_from], [add(today, 3), today]);
  const done = (args: object) => use<{ task: Task; log: Entry }>("complete_task", { task: id, ...args });
  const first = await done({ day: today });
  assert.deepEqual([first.task.due, first.task.last_done_by, first.task.moved_from], [addMonths(today, 12), "Anna", undefined]);
  // The invoice comes later.
  const again = await done({ day: today, by: "Karin", cost: 89.5 });
  assert.deepEqual(again.log, { ...first.log, by: "Karin", cost: 89.5 });
  await done({ day: add(today, -400), cost: 80 });
  await assert.rejects(done({ day: add(today, 2) }), /hasn't come/);
  const all = await log({ task: id });
  assert.deepEqual([all.total, all.currency, all.log.map((e) => e.cost)], [2, "EUR", [89.5, 80]]);

  // Only what it says changes.
  const [changed] = await set({ id, name: "Sweep the chimney" });
  assert.deepEqual(changed, { ...first.task, name: "Sweep the chimney", last_done_by: "Karin", times_done: 2 });
  assert.equal((await set({ id, days_between: 30 }))[0]!.due, add(today, 30));

  // A line that goes means that it wasn't done then, and a task that goes leaves the log.
  await use("delete_items", { ids: [again.log.id] });
  assert.equal((await list())[0]!.last_done, add(today, -400));
  await use("delete_items", { ids: [id] });
  assert.deepEqual([(await list()).length, (await log()).total], [0, 1]);

  const [once] = await set({ name: "Shelf", once_on: today });
  await done({ task: once!.id, day: today });
  await assert.rejects(use("move_task", { task: once!.id, day: today }), /nothing left/);
  assert.deepEqual([(await list()).length, (await list({ finished: true })).length], [0, 1]);
});

test("an agent writes in the log", async () => {
  const { use, set, log, house, barn } = await home();
  const write = async (...lines: object[]) => (await use<{ log: Entry[] }>("set_log", { log: lines })).log;
  const [roof] = await write({ text: "New roof", day: "2024-06-01", about: barn, by: "Takfirman", cost: 12000.1 }, { text: "Gutters", day: "2024-06-02", cost: 0.2 }, { text: "Painted", day: "2025-05-05", about: house });
  const all = await log();
  assert.deepEqual(all.years, [{ year: "2025", entries: 1 }, { year: "2024", entries: 2, cost: 12000.3 }]);
  assert.deepEqual((await log({ within: barn })).log, [roof]);
  assert.deepEqual((await log({ from: "2024-06-02", to: "2024-12-31" })).log.map((e) => e.text), ["Gutters"]);
  assert.deepEqual((await log({ limit: 1 })).total, 3);
  assert.deepEqual(await write({ id: roof!.id, cost: 11000 }), [{ ...roof, cost: 11000 }]);
  const before = JSON.stringify(await log());
  for (const [line, why] of [
    [{ text: "x" }, /a text and a day/],
    [{ day: today }, /a text and a day/],
    [{ text: "x", day: add(today, 5) }, /hasn't come/],
    [{ id: roof!.id, text: "" }, /a text and a day/],
  ] as const) await assert.rejects(write({ text: "Not this either", day: today }, line), why);
  assert.equal(JSON.stringify(await log()), before);

  // A task isn't done twice on a day.
  const [task] = await set({ name: "Sweep", days_between: 1 });
  const ids: string[] = [];
  for (const day of [today, add(today, -1)]) ids.push((await use<{ log: Entry }>("complete_task", { task: task!.id, day })).log.id);
  await assert.rejects(write({ id: ids[0], day: add(today, -1) }), /already/);
});

test("an agent says that a guide was done", async () => {
  const { use, log } = await home();
  const { guides } = await use<{ guides: { id: string }[] }>("set_guides", { guides: [{ name: "Closing for winter" }] });
  const guide = guides[0]!.id;
  const line = await use<Entry>("finish_guide", { guide, day: today });
  assert.deepEqual([line.text, line.by, line.day], ["Closing for winter", "Anna", today]);
  assert.deepEqual(await use("finish_guide", { guide, day: today, by: "Bert" }), line);
  assert.deepEqual((await log()).log, [line]);
  await assert.rejects(use("finish_guide", { guide, day: add(today, 3) }), /hasn't come/);
  await assert.rejects(use("finish_guide", { guide: "no-such-id", day: today }), /no guide/);
  await use("finish_guide", { guide, day: add(today, -1) });
  await assert.rejects(use("set_log", { log: [{ id: line.id, day: add(today, -1) }] }), /already/);
});
