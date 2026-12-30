import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { Training } from "../src/training.ts";
import { device, FakeServer } from "./server.ts";

const HOUR = 3_600_000;

async function training(): Promise<Training> {
  return new Training((await device(new FakeServer())).log);
}

test("a workout by a routine goes through its exercises", async () => {
  const t = await training();
  for (const name of ["Squat", "Row", "Press"]) t.choose(name);
  const routine = t.log.put("routine", { name: "A", exercises: ["ex-squat", "ex-row"], createdAt: 1 });
  assert.equal(t.startLabel(), "Start A");
  assert.deepEqual(t.otherStarts().map((s) => s.label), ["No routine"]);
  t.start();
  const session = () => t.active()!;
  assert.equal(session().routineId, routine);
  assert.equal(t.current(session()), "ex-squat");

  const draft = t.draftFor(session(), "ex-squat");
  draft.weight = 100;
  t.logSet(session(), "ex-squat", draft);
  assert.equal(t.draftFor(session(), "ex-squat").weight, 100, "the next set is like the one before");
  assert.deepEqual(t.neighbours(session(), "ex-squat"), { previousId: null, nextId: "ex-row" });

  // Another exercise instead of the one planned.
  t.switchTo("ex-row");
  t.swap = "ex-row";
  t.choose("Press");
  assert.deepEqual(session().plan, ["ex-squat", "ex-press"]);
  assert.equal(t.current(session()), "ex-press");
  assert.equal(t.swap, undefined);

  const { id } = session();
  assert.equal(t.finish(session()), true);
  assert.equal(t.active(), undefined);
  assert.ok(t.canContinue(t.log.get("session", id)!));
});

test("what's dialled in stays while looking at another exercise", async () => {
  const t = await training();
  t.start(null);
  t.choose("Squat");
  const session = t.active()!;
  t.draftFor(session, "ex-squat").weight = 77.5;
  t.choose("Row");
  t.draftFor(session, "ex-row").weight = 40;
  t.switchTo("ex-squat");
  assert.equal(t.draftFor(session, "ex-squat").weight, 77.5);
  t.switchTo("ex-row");
  assert.equal(t.draftFor(session, "ex-row").weight, 40);
});

test("a workout without sets leaves nothing, and a discarded one can come back", async () => {
  const t = await training();
  t.start(null);
  assert.equal(t.finish(t.active()!), false);
  assert.deepEqual(t.sessions(), []);

  t.start(null);
  t.choose("Squat");
  const session = t.active()!;
  t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"));
  const sets = t.sets();
  const { undo } = t.discard(session);
  assert.deepEqual([t.sessions(), t.sets()], [[], []]);
  undo();
  assert.deepEqual(t.active(), session);
  assert.deepEqual(t.sets(), sets);
});

test("workouts that were forgotten are closed when the app starts", async () => {
  const t = await training();
  const now = Date.now();
  const recent = t.log.put("session", { startedAt: now - HOUR, endedAt: null });
  const old = t.log.put("session", { startedAt: now - 30 * HOUR, endedAt: null });
  const empty = t.log.put("session", { startedAt: now - 40 * HOUR, endedAt: null });
  t.log.put("set", { sessionId: old, exerciseId: "ex-squat", weight: 1, reps: 1, warmup: false, at: now - 29 * HOUR });
  t.closeStale();
  assert.equal(t.active()?.id, recent);
  assert.equal(t.log.get("session", old)!.endedAt, now - 29 * HOUR);
  assert.equal(t.log.get("session", empty), undefined);
});
