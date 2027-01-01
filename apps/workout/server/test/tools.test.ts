import assert from "node:assert/strict";
import { test } from "node:test";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

interface Given {
  weight_kg: number;
  reps: number;
  warmup?: boolean;
}

interface Workout {
  id: string;
  started: string;
  ended?: string;
  going_on?: boolean;
  routine?: string;
  volume_kg: number;
  exercises: { exercise: string; sets: Given[] }[];
}

interface Routine {
  id: string;
  name: string;
  exercises: string[];
}

const set = (weight_kg: number, reps: number, warmup?: true): Given => ({ weight_kg, reps, ...(warmup && { warmup }) });
const warm = set(40, 5, true);

function gym() {
  const server = start(app);
  const sam = new Person(app, server, "Sam");
  /** A workout in January 2026, from six to seven in the evening in Sweden. */
  const add = (day: string, exercises: object, more = {}) => sam.use<Workout>("log_workout", { started: `2026-01-${day}T18:00:00+01:00`, ended: `2026-01-${day}T19:00:00+01:00`, exercises, ...more });
  const list = (args = {}) => sam.use<{ total: number; workouts: Workout[] }>("list_workouts", args);
  return { server, sam, add, list };
}

test("an agent adds workouts, and sees how they went", async () => {
  const { server, sam, add, list } = gym();
  const first = await add("05", [{ exercise: "Squat", sets: [warm, set(60, 5), set(60, 5)] }, { exercise: "Zercher carry", sets: [set(0, 1)] }]);
  assert.deepEqual(first, {
    id: first.id,
    started: "2026-01-05T17:00:00.000Z",
    ended: "2026-01-05T18:00:00.000Z",
    volume_kg: 600,
    exercises: [{ exercise: "Squat", sets: [warm, set(60, 5), set(60, 5)] }, { exercise: "Zercher carry", sets: [set(0, 1)] }],
  });
  const second = await add("12", [{ exercise: "squat ", sets: [set(70, 3)] }]); // the same exercise
  assert.deepEqual(await list(), { total: 2, workouts: [second, first] });
  assert.deepEqual(await list({ exercise: "Zercher carry" }), { total: 1, workouts: [first] });
  assert.deepEqual(await list({ from: "2026-01-06T00:00:00Z", to: "2026-01-20T00:00:00Z" }), { total: 1, workouts: [second] });
  assert.deepEqual((await list({ offset: 1 })).workouts, [first]);

  const { exercises } = await sam.use<{ exercises: object[] }>("list_exercises");
  assert.deepEqual(exercises, [
    { name: "Squat", workouts: 2, last_done: second.started, last_top_set: set(70, 3) },
    { name: "Zercher carry", workouts: 1, last_done: first.started, last_top_set: set(0, 1) },
  ]);
  const progress = await sam.use<{ best: object[]; history: object[] }>("get_progress", { exercise: "Squat" });
  // Epley: 70 × (1 + 3/30) and 60 × (1 + 5/30).
  assert.deepEqual(progress.history, [
    { workout: second.id, started: second.started, top_set: set(70, 3), estimated_one_rep_max_kg: 77, volume_kg: 210, record: true },
    { workout: first.id, started: first.started, top_set: set(60, 5), estimated_one_rep_max_kg: 70, volume_kg: 600 },
  ]);
  assert.equal(progress.best.length, 2);

  const eve = new Person(app, server, "Eve");
  assert.deepEqual(await eve.use("list_workouts"), { total: 0, workouts: [] });
  await assert.rejects(eve.use("delete_workout", { workout: first.id }), /no workout/);
});

test("an agent corrects and deletes a workout", async () => {
  const { sam, add, list } = gym();
  const { id } = await add("05", [{ exercise: "Squat", sets: [warm, set(60, 5)] }, { exercise: "Dip", sets: [set(0, 8)] }]);
  const update = (args: object) => sam.use<Workout>("update_workout", { workout: id, ...args });
  const sets = (w: Workout) => w.exercises.map((e) => [e.exercise, ...e.sets.map((s) => s.weight_kg)]);

  assert.deepEqual(sets(await update({ exercises: [{ exercise: "Squat", sets: [warm, set(62.5, 5), set(65, 5)] }] })), [["Squat", 40, 62.5, 65], ["Dip", 0]]);
  assert.deepEqual(sets(await update({ exercises: [{ exercise: "Squat", sets: [set(65, 5)] }, { exercise: "Row", sets: [set(50, 8)] }] })), [["Squat", 65], ["Dip", 0], ["Row", 50]]);
  assert.deepEqual(sets(await update({ exercises: [{ exercise: "Row", sets: [] }] })), [["Squat", 65], ["Dip", 0]]);
  const moved = await update({ started: "2026-01-04T12:00:00Z" });
  assert.deepEqual([moved.started, moved.ended, sets(moved)], ["2026-01-04T12:00:00.000Z", "2026-01-04T13:00:00.000Z", [["Squat", 65], ["Dip", 0]]]);

  for (const [args, why] of [
    [{ exercises: [{ exercise: "Squat", sets: [] }, { exercise: "Dip", sets: [] }] }, /nothing of the workout/],
    [{ ended: "2026-01-04T11:00:00Z" }, /after it starts/],
    [{ ended: "2026-01-06T11:00:00Z" }, /longer than a day/],
    [{ started: "2026-02-30T11:00:00Z" }, /no such time/],
    [{ started: "2026-01-04" }, /must match/],
    [{ exercises: [{ exercise: "!", sets: [set(1, 1)] }] }, /can't be the name/],
  ] as const) await assert.rejects(update(args), why);
  assert.deepEqual((await list()).workouts, [moved]);

  await sam.use("delete_workout", { workout: id });
  assert.equal((await list()).total, 0);
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  await assert.rejects(sam.use("log_workout", { started: new Date().toISOString(), ended: soon, exercises: [{ exercise: "Dip", sets: [set(0, 8)] }] }), /future/);
});

test("an agent makes routines, and leaves a workout that's going on alone", async () => {
  const { sam, add, list } = gym();
  const change = (args: object) => sam.use<Routine>("set_routine", args);
  const push = await change({ name: "Push", exercises: ["Bench Press", "Dip", "bench press"] });
  assert.deepEqual(push.exercises, ["Bench Press", "Dip"]);
  const legs = await change({ name: "Legs", exercises: ["Squat"] });
  await add("05", [{ exercise: "Bench Press", sets: [set(50, 5)] }], { routine: push.id });
  assert.equal((await list()).workouts[0]!.routine, "Push");
  const routines = () => sam.use<{ routines: Routine[]; due?: string }>("list_routines");
  assert.deepEqual(await routines(), { routines: [push, legs], due: legs.id });
  assert.deepEqual(await change({ routine: push.id, name: "Press" }), { ...push, name: "Press" });
  await sam.use("delete_routine", { routine: legs.id });
  assert.deepEqual((await routines()).routines.map((r) => r.name), ["Press"]);
  await assert.rejects(change({ name: "Empty" }), /which exercises/);
  await assert.rejects(change({ routine: legs.id, name: "Gone" }), /no routine/);

  const log = `log_${sam.id}`;
  await sam.sync(sam.write("session", log, `${log}_${"a".repeat(32)}`, { startedAt: Date.now(), endedAt: null }));
  const [now] = (await list()).workouts;
  assert.equal(now!.going_on, true);
  await assert.rejects(sam.use("update_workout", { workout: now!.id, exercises: [{ exercise: "Dip", sets: [set(0, 5)] }] }), /going on/);
  await assert.rejects(sam.use("delete_workout", { workout: now!.id }), /going on/);
});
