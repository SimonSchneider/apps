import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { data } from "../src/data.ts";
import { partsOf } from "../src/say.ts";
import { byYear, change, complete, currencyOf, finish, idsIn, marksOf, monthsOf, move, movedFrom, newTask, parseCost, planned, removeEntry, timesDone, upkeepOf, type TaskValues } from "../src/upkeep.ts";

let users = 0;
/** Someone with a property. */
async function open() {
  const user = `user-${++users}`;
  const store = await Store.open(user, await Storage.open(data, user));
  const scope = store.createRoot("property", { name: "The cottage" });
  const only = () => upkeepOf(store, scope)[0]!;
  return { store, scope, only };
}
const now = "2027-01-02";
const monthly: TaskValues = { name: "Clean the filter", about: null, repeat: "months", interval: 1, on: "", date: "" };

test("doing a task writes in the log, and it's due again after that", async () => {
  const { store, scope, only } = await open();
  newTask(store, scope, { ...monthly, about: "the-heat-pump" }, now);
  assert.equal(only().due, now);
  const undo = complete(store, only(), "Anna", now);
  assert.equal(only().due, "2027-02-02");
  const [entry] = store.all("record", scope);
  assert.deepEqual([entry!.text, entry!.about, entry!.day, entry!.due, entry!.by, entry!.cost], ["Clean the filter", "the-heat-pump", now, now, "Anna", null]);
  // A second tap on the same day adds nothing.
  complete(store, only(), "Bert", now);
  assert.equal(store.all("record", scope).length, 1);
  undo();
  assert.equal(only().due, now);
  // An earlier day counts from there, and never makes a later one undone.
  complete(store, only(), "Anna", now);
  complete(store, only(), "Anna", "2026-12-20");
  assert.equal(only().due, "2027-02-02");
  assert.deepEqual(only().done.map((entry) => entry.day), [now, "2026-12-20"]);
});

test("what was said about a deleted line isn't there when the task is done again that day", async () => {
  const { store, scope, only } = await open();
  newTask(store, scope, monthly, now);
  complete(store, only(), "Anna", now);
  const entry = only().done[0]!;
  store.update(entry, { cost: 200, note: "Expensive" });
  store.create("file", scope, { about: entry.id, upload: "a-photo" });
  const undo = removeEntry(store, only().done[0]!);
  assert.equal(only().due, now);
  assert.equal(store.all("file", scope).length, 0);
  undo();
  assert.equal(only().done[0]!.cost, 200);
  assert.equal(store.all("file", scope).length, 1);
  removeEntry(store, only().done[0]!);
  complete(store, only(), "Bert", now);
  const again = only().done[0]!;
  assert.deepEqual([again.by, again.cost, again.note], ["Bert", null, ""]);
  assert.equal(store.all("file", scope).length, 0);
});

test("a line that got another day doesn't stand in the way of the day it had", async () => {
  const { store, scope, only } = await open();
  newTask(store, scope, monthly, now);
  complete(store, only(), "Anna", now);
  store.update(only().done[0]!, { day: "2026-12-30", cost: 100 });
  complete(store, only(), "Anna", now);
  assert.deepEqual(only().done.map((entry) => [entry.day, entry.cost]), [[now, null], ["2026-12-30", 100]]);
});

test("a task moves until it's done, and another schedule ends that", async () => {
  const { store, scope, only } = await open();
  newTask(store, scope, monthly, now);
  const undo = move(store, only(), "2027-01-09");
  assert.deepEqual([only().due, movedFrom(only())], ["2027-01-09", now]);
  undo();
  assert.deepEqual([only().due, movedFrom(only())], [now, undefined]);
  move(store, only(), "2027-01-09");
  change(store, only(), { name: "Clean both filters" });
  assert.equal(only().due, "2027-01-09");
  change(store, only(), { repeat: "on", interval: null, on: "month 15" });
  assert.deepEqual([only().due, movedFrom(only())], ["2027-01-15", undefined]);
});

test("what's late, this month and later", async () => {
  const { store, scope } = await open();
  for (const date of ["2027-02-01", "2027-01-31", now, "2027-01-01"]) newTask(store, scope, { ...monthly, name: date, repeat: "", interval: null, date }, now);
  const names = Object.values(planned(upkeepOf(store, scope), now)).map((tasks) => tasks.map((u: { task: { name: string } }) => u.task.name));
  assert.deepEqual(names, [["2027-01-01"], [now, "2027-01-31"], ["2027-02-01"]]);
});

test("a place has what's in it, however deep", async () => {
  const { store, scope } = await open();
  const house = store.create("place", scope, { name: "House" });
  const hall = store.create("place", scope, { name: "Hall", inside: house });
  const pump = store.create("thing", scope, { name: "Heat pump", place: hall });
  store.create("thing", scope, { name: "Mower" });
  assert.deepEqual([...idsIn(store, store.get("place", house)!)], [house, hall, pump]);
});

test("the log is by year, with what it cost", async () => {
  const { store, scope } = await open();
  for (const [day, cost] of [["2026-07-06", 0.1], ["2026-11-12", 0.2], ["2027-01-01", null], ["2026-03-01", null]] as const) store.create("record", scope, { text: day, day, cost });
  assert.deepEqual(
    byYear(store.all("record", scope)).map(({ year, entries, cost }) => [year, cost, ...entries.map((entry) => entry.day)]),
    [["2027", undefined, "2027-01-01"], ["2026", 0.3, "2026-11-12", "2026-07-06", "2026-03-01"]],
  );
});

test("amounts as people type them", () => {
  for (const [text, amount] of [["1890", 1890], ["1 890,50", 1890.5], ["1,890.50", 1890.5], ["1.890", 1890], ["249,5", 249.5], ["0", 0], ["12 345 678", 12345678]] as const) assert.equal(parseCost(text), amount, text);
  for (const text of ["", "kr", "-5", "1,2,3", "12.34.56", "1890.", "1.8905"]) assert.equal(parseCost(text), undefined, text);
});

test("months that are whole years are said as years", () => {
  assert.deepEqual(partsOf({ repeat: "months", interval: 24 }), { n: 2, unit: "years" });
  assert.deepEqual(partsOf({ repeat: "months", interval: 18 }), { n: 18, unit: "months" });
  assert.deepEqual(partsOf({ repeat: "days", interval: 14 }), { n: 2, unit: "weeks" });
});

test("costs are in kronor until someone says otherwise", () => {
  assert.deepEqual(["", "x", "EUR"].map((currency) => currencyOf({ currency })), ["SEK", "SEK", "EUR"]);
});

test("a guide that's done is a line in the log, at most once a day", async () => {
  const { store, scope } = await open();
  const guide = () => store.all("guide", scope)[0]!;
  store.create("guide", scope, { name: "Closing for winter", about: "the-house" });
  const undo = finish(store, guide(), "Anna", now)!;
  const [entry] = timesDone(store, guide());
  assert.deepEqual([entry!.text, entry!.about, entry!.task, entry!.day, entry!.by], ["Closing for winter", "the-house", null, now, "Anna"]);
  assert.equal(finish(store, guide(), "Bert", now), undefined);
  undo();
  assert.deepEqual(timesDone(store, guide()), []);
  finish(store, guide(), "Bert", now);
  finish(store, guide(), "Anna", "2027-10-20");
  assert.deepEqual(timesDone(store, guide()).map(({ day, by }) => `${day} ${by}`), ["2027-10-20 Anna", `${now} Bert`]);
});

test("the year has what was done, and what follows if everything is done in time", async () => {
  const { store, scope } = await open();
  const year = (year: string, day = now) =>
    monthsOf(year, upkeepOf(store, scope), store.all("record", scope), day).map(({ done, expected }) => `${done.length}/${expected.map((e) => `${e.upkeep.task.name} ${e.day.slice(5)}`).join()}`);
  const late = newTask(store, scope, { ...monthly, name: "a", interval: 5, date: "2026-12-20" }, "2026-12-01");
  // It's late, so it counts from today: January, June and November.
  assert.deepEqual(year("2027"), ["0/a 01-02", "0/", "0/", "0/", "0/", "0/a 06-02", "0/", "0/", "0/", "0/", "0/a 11-02", "0/"]);
  assert.deepEqual(year("2028").slice(0, 4), ["0/", "0/", "0/", "0/a 04-02"]);
  assert.ok(year("2026").every((month) => month === "0/"));
  complete(store, upkeepOf(store, scope)[0]!, "Anna", now);
  assert.deepEqual(year("2027").slice(0, 6), ["1/", "0/", "0/", "0/", "0/", "0/a 06-02"]);
  store.remove(store.get("task", late)!);

  // Every Monday is once a month, and moving it is only about the next time.
  newTask(store, scope, { ...monthly, name: "b", repeat: "on", interval: null, on: "week 1" }, now);
  newTask(store, scope, { ...monthly, name: "c", repeat: "", interval: null, date: "2027-03-09" }, now);
  move(store, upkeepOf(store, scope).find((u) => u.task.name === "b")!, "2027-02-10");
  assert.deepEqual(year("2027").slice(0, 4), ["1/", "0/b 02-10", "0/b 03-01,c 03-09", "0/b 04-05"]);
});

test("a task that was moved to today and is done for the second time today doesn't repeat forever", async () => {
  const { store, scope, only } = await open();
  newTask(store, scope, monthly, now);
  complete(store, only(), "Anna", now);
  move(store, only(), now);
  const [january, february] = monthsOf("2027", [only()], [], now);
  assert.deepEqual([january!.expected.length, february!.expected[0]!.day], [1, "2027-02-02"]);
});

test("what's late is marked on the thing and on every place that it's in", async () => {
  const { store, scope } = await open();
  const house = store.create("place", scope, { name: "House", kind: "building" });
  const hall = store.create("place", scope, { name: "Hall", kind: "room", inside: house });
  const pump = store.create("thing", scope, { name: "Pump", place: hall });
  const barn = store.create("place", scope, { name: "Barn", kind: "building" });
  newTask(store, scope, { ...monthly, about: pump, date: "2026-12-20" }, now);
  newTask(store, scope, { ...monthly, about: house, date: "2027-01-20" }, now);
  newTask(store, scope, { ...monthly, about: barn, date: "2027-03-01" }, now);
  newTask(store, scope, { ...monthly, date: "2026-12-20" }, now);
  const late = { late: 1, month: 0 };
  assert.deepEqual(Object.fromEntries(marksOf(store, scope, now)), { [pump]: late, [hall]: late, [house]: { late: 1, month: 1 } });
});
