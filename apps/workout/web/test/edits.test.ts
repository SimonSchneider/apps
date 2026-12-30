import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import * as edits from "../src/log/edits.ts";
import type { Log } from "../src/log/log.ts";
import { device, FakeServer } from "./server.ts";

/** Two workouts, one with only squats, and a routine. */
async function filled(): Promise<Log> {
  const { log } = await device(new FakeServer());
  const set = (id: string, sessionId: string, exerciseId: string) => ({ type: "set" as const, id, sessionId, exerciseId, weight: 50, reps: 5, warmup: false, at: 1500 });
  log.putAll([
    { type: "exercise", id: "ex-squat", name: "Squat" },
    { type: "exercise", id: "ex-row", name: "Row" },
    { type: "session", id: "one", startedAt: 1000, endedAt: 2000, plan: ["ex-squat", "ex-row"] },
    { type: "session", id: "two", startedAt: 3000, endedAt: 4000 },
    set("a", "one", "ex-squat"),
    set("b", "one", "ex-row"),
    set("c", "two", "ex-squat"),
    { type: "routine", id: "r", name: "A", exercises: ["ex-squat", "ex-row"], createdAt: 1 },
  ]);
  return log;
}

/** Everything there is, to compare. */
const all = (log: Log) =>
  (["exercise", "session", "set", "routine"] as const).map((type) => [...log.all(type)].sort((a, b) => (a.id < b.id ? -1 : 1)));

test("renaming an exercise moves its sets and plans, and can be undone", async () => {
  const log = await filled();
  const before = all(log);
  const { id, message, undo } = edits.renameExercise(log, "ex-squat", " Front  squat ");
  assert.deepEqual([id, message], ["ex-front-squat", "Renamed to Front squat"]);
  assert.equal(log.get("exercise", "ex-squat"), undefined);
  assert.deepEqual(log.get("set", "c")!.exerciseId, id);
  assert.deepEqual(log.get("routine", "r")!.exercises, [id, "ex-row"]);
  assert.deepEqual(log.get("session", "one")!.plan, [id, "ex-row"]);
  undo();
  assert.deepEqual(all(log), before);
});

test("a name that's taken makes one exercise of two", async () => {
  const log = await filled();
  const before = all(log);
  const { message, undo } = edits.renameExercise(log, "ex-row", "squat");
  assert.equal(message, "Merged into Squat");
  assert.equal(log.get("exercise", "ex-squat")!.name, "Squat");
  assert.deepEqual(log.get("routine", "r")!.exercises, ["ex-squat"]);
  undo();
  assert.deepEqual(all(log), before);
});

test("another way to write the same name keeps the exercise", async () => {
  const log = await filled();
  const { id, message } = edits.renameExercise(log, "ex-squat", "SQUAT");
  assert.deepEqual([id, message], ["ex-squat", undefined]);
  assert.equal(edits.nameOf(log, id), "SQUAT");
});

test("deleting an exercise takes the workouts that had nothing else, and can be undone", async () => {
  const log = await filled();
  const before = all(log);
  const { undo } = edits.deleteExercise(log, "ex-squat");
  assert.deepEqual(log.all("set").map((s) => s.id), ["b"]);
  assert.deepEqual(log.all("session").map((s) => s.id), ["one"]);
  assert.deepEqual(log.get("routine", "r")!.exercises, ["ex-row"]);
  undo();
  assert.deepEqual(all(log), before);
});

test("exercises that only sets know of still have a name", async () => {
  const log = await filled();
  log.remove(["ex-row"]);
  assert.deepEqual(edits.allExercises(log).find((e) => e.id === "ex-row"), { id: "ex-row", name: "Row" });
  assert.equal(edits.ensureExercise(log, "  "), undefined);
});

test("a set that's added is like the last one", async () => {
  const log = await filled();
  const id = edits.addSet(log, log.get("session", "one")!, "ex-row");
  const { weight, reps, at } = log.get("set", id)!;
  assert.deepEqual([weight, reps], [50, 5]);
  assert.ok(at > 1500 && at <= 2000);
});
