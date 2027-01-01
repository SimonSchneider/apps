import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { address, chores, complete, dueBefore, grouped, laterDays, move } from "../src/chores.ts";
import { data } from "../src/data.ts";
import { addOld, readOld } from "../src/old.ts";

let users = 0;
const open = async () => {
  const user = `user-${++users}`;
  return Store.open(user, await Storage.open(data, user));
};
const now = "2026-12-30";

test("groups by when something is due", async () => {
  const store = await open();
  const list = store.createRoot("list", { name: "Home" });
  for (const date of ["2026-12-29", now, "2026-12-31", "2027-01-06", "2027-01-07", "2027-01-29", "2027-01-30"]) store.create("chore", list, { name: date, date });
  assert.deepEqual(
    grouped(chores(store).values(), now).map((g) => [g.title, ...g.chores.map((c) => c.due)]),
    [["Overdue", "2026-12-29"], ["Today", now], ["Tomorrow", "2026-12-31"], ["This week", "2027-01-06"], ["This month", "2027-01-07", "2027-01-29"], ["Later", "2027-01-30"]],
  );
  assert.deepEqual(
    grouped([], now).map((g) => g.title),
    ["Today", "Tomorrow"],
    "these show without chores too",
  );
});

test("doing and moving a chore, and undoing it", async () => {
  const store = await open();
  const list = store.createRoot("list", { name: "Home" });
  const id = store.create("chore", list, { name: "Bins", repeat: "days", interval: 7, createdOn: "2026-12-01" });
  const get = () => chores(store).get(id)!;
  const undoMove = move(store, get(), "2026-12-31");
  assert.equal(get().due, "2026-12-31");
  assert.equal(dueBefore(get()), "2026-12-01", "a moved chore knows when it was due");
  undoMove();
  assert.equal(get().due, "2026-12-01");
  assert.equal(dueBefore(get()), undefined);
  move(store, get(), now);
  const undo = complete(store, get(), "Anna", now);
  assert.equal(get().due, "2027-01-06");
  assert.equal(get().dones[0]!.name, "Anna");
  undo();
  assert.equal(get().due, now, "it's where it was moved to again");

  // Done, brought back to today, and done again: that's one time, and it's due in a week.
  complete(store, get(), "Anna", now);
  move(store, get(), now);
  assert.equal(get().due, now);
  const undoSecond = complete(store, get(), "Bert", now);
  assert.equal(get().due, "2027-01-06");
  assert.equal(get().dones.length, 1);
  undoSecond();
  assert.equal(get().due, now);
  assert.equal(get().dones[0]!.name, "Anna");
});

test("days to move to", () => {
  assert.deepEqual(laterDays("2026-12-30").map((d) => d.day), ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-04", "2027-01-06"]);
  // On a Friday, tomorrow is the Saturday.
  assert.deepEqual(laterDays("2027-01-01").map((d) => d.label), ["Tomorrow", "In 2 days", "Monday", "In a week"]);
});

test("links that can be opened", () => {
  assert.equal(address("example.com/a"), "https://example.com/a");
  assert.equal(address("localhost:8080"), "https://localhost:8080/");
  assert.equal(address("http://example.com"), "http://example.com/");
  for (const bad of ["", "javascript:alert(1)", "data:text/html,x"]) assert.equal(address(bad), undefined, bad);
});

const day = (text: string) => Date.parse(text) / 86_400_000;
const old = (changes: { last?: string; snoozed?: number; events?: string[] } = {}) => {
  const chore = (id: string, fields: object) => ({
    id, name: id, interval: 0, last_completion: 0, snoozed_for: 0, created_at: day("2026-01-01"), chore_list_id: "listAAAAAAAAAAA", created_by: "u1", repeats_left: -1, chore_type: "interval", link: null, ...fields,
  });
  return JSON.stringify({
    format: "chore-tracker",
    version: 1,
    user: [{ id: "u1", display_name: "anna" }],
    chore_list: [{ id: "listAAAAAAAAAAA", name: "Home", created_at: 0, updated_at: 0 }, { id: "listBBBBBBBBBBB", name: "Cabin", created_at: 0, updated_at: 0 }],
    chore_list_members: [],
    chore: [
      chore("bins", { interval: 7, last_completion: day(changes.last ?? "2026-12-20"), snoozed_for: changes.snoozed ?? 0, link: "https://example.com" }),
      chore("snoozed", { interval: 7, last_completion: day("2026-12-20"), snoozed_for: 5 }),
      chore("early", { interval: 30, last_completion: day("2026-12-20"), snoozed_for: -20 }),
      chore("never", { interval: 7, snoozed_for: 2 }),
      chore("limited", { interval: 1, last_completion: day("2026-12-20"), repeats_left: 2 }),
      chore("once", { chore_type: "oneshot", repeats_left: 1 }),
      chore("onceDone", { chore_type: "oneshot", repeats_left: 0, last_completion: day("2026-02-01") }),
      chore("dated", { chore_type: "date", repeats_left: 1, last_completion: day("2027-02-01") }),
      chore("datedDone", { chore_type: "date", repeats_left: 0, last_completion: day("2026-03-01") }),
    ],
    chore_event: [
      ...(changes.events ?? ["2026-12-13", "2026-12-20", "2026-12-20"]).map((d) => ["bins", d]),
      ["snoozed", "2026-12-20"], ["early", "2026-12-20"], ["limited", "2026-12-19"], ["limited", "2026-12-20"], ["onceDone", "2026-02-01"], ["datedDone", "2026-03-01"],
    ].map(([chore_id, d], i) => ({ id: `e${i}`, chore_id, occurred_at: day(d!), event_type: "complete", created_by: "u1" })),
  });
};

test("chores from the old app are due when they were", async () => {
  const store = await open();
  assert.deepEqual(addOld(store, readOld(old()), "count"), { lists: 2, chores: 9, dones: 8 });
  assert.equal(store.all("list").length, 0, "counting adds nothing");
  addOld(store, readOld(old()));
  const all = [...chores(store).values()];
  assert.deepEqual(Object.fromEntries(all.map((c) => [c.row.name, c.due ?? null])), {
    bins: "2026-12-27",
    snoozed: "2027-01-01",
    early: "2026-12-30",
    never: "2026-01-03",
    limited: "2026-12-21",
    once: "2026-01-01",
    onceDone: null,
    dated: "2027-02-01",
    datedDone: null,
  });
  const of = (name: string) => all.find((c) => c.row.name === name)!;
  assert.deepEqual(of("bins").dones.map((d) => [d.day, d.name]), [["2026-12-20", "anna"], ["2026-12-13", "anna"]]);
  assert.equal(of("limited").row.times, 4);
  assert.equal(of("bins").row.link, "https://example.com");
});

test("importing again adds only what's new", async () => {
  const store = await open();
  addOld(store, readOld(old()));
  assert.deepEqual(addOld(store, readOld(old())), { lists: 0, chores: 0, dones: 0 });
  assert.equal(store.all("chore").length, 9);
  const find = (name: string) => [...chores(store).values()].find((c) => c.row.name === name)!;
  store.remove(find("once").row);
  store.remove(find("bins").dones.at(-1)!);
  const newer = old({ last: "2026-12-27", snoozed: 2, events: ["2026-12-13", "2026-12-20", "2026-12-27"] });
  assert.deepEqual(addOld(store, readOld(newer)), { lists: 0, chores: 0, dones: 1 });
  assert.equal(store.all("chore").length, 8, "what was deleted here stays deleted");
  assert.equal(find("bins").due, "2027-01-05");
  // What was done here since counts more than a move in the file.
  complete(store, find("bins"), "", "2026-12-28");
  addOld(store, readOld(newer));
  assert.equal(find("bins").due, "2027-01-04"); // 28 December and a week
});

test("other files", () => {
  for (const text of ["", "[]", "null", '{"app":"workout","records":[]}', '{"format":"chore-tracker"}']) assert.throws(() => readOld(text));
});
