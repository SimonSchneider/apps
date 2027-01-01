import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { forHealth, Health } from "../src/health.ts";
import { device, FakeServer } from "./server.ts";

/** What localStorage does, for one test. */
function keeper() {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
}

test("Apple Health gets the workouts that are finished, and is told of those that were deleted", async () => {
  const { log } = await device(new FakeServer());
  const early = log.put("session", { startedAt: 1000, endedAt: 2000 });
  const late = log.put("session", { startedAt: 5000, endedAt: 9000 });
  log.put("session", { startedAt: 10_000, endedAt: null }); // going on
  log.put("session", { startedAt: 12_000, endedAt: 12_000 }); // no time at all
  log.put("set", { sessionId: late, exerciseId: "ex-squat", weight: 100, reps: 5, warmup: false, at: 6000 });

  assert.deepEqual(forHealth(log, 0), { workouts: [{ id: early, start: 1000, end: 2000 }, { id: late, start: 5000, end: 9000 }], removed: [] });
  // Only those that ended since it was turned on.
  assert.deepEqual(forHealth(log, 2001), { workouts: [{ id: late, start: 5000, end: 9000 }], removed: [] });

  // A deleted one is named whenever it ended, as it may have been saved before.
  log.remove([early]);
  assert.deepEqual(forHealth(log, 2001), { workouts: [{ id: late, start: 5000, end: 9000 }], removed: [early] });
  // It can come back, by undoing that.
  log.put("session", { id: early, startedAt: 1000, endedAt: 2000 });
  assert.deepEqual(forHealth(log, 2001).removed, []);
});

test("the app for iPhone is told once about what it took, and again about what it couldn't save", async () => {
  const { log } = await device(new FakeServer());
  const first = log.put("session", { startedAt: 1000, endedAt: 2000 });
  const asked: { ask: string; workouts?: { id: string }[]; removed?: string[] }[] = [];
  let allowed = false;
  let failing = true;
  const health = new Health(
    async (message) => {
      const m = message as (typeof asked)[number];
      asked.push(m);
      if (m.ask === "allow") return { allowed };
      return { saved: [], removed: [], failed: failing ? m.workouts!.map((w) => w.id) : [], there: failing ? 0 : m.workouts!.length };
    },
    log,
    "someone",
    keeper(),
  );
  let changes = 0;
  health.subscribe(() => changes++);

  // Nothing is said before it's turned on, and it isn't if Health refuses.
  await health.tell();
  assert.equal(await health.turnOn(), false);
  assert.equal(health.since, undefined);
  assert.deepEqual(asked, [{ ask: "allow" }]);

  // From then on, only what ends later is saved.
  allowed = true;
  assert.equal(await health.turnOn(), true);
  assert.ok(health.since! > 2000);
  await health.tell();
  assert.deepEqual(asked.at(-1), { ask: "workouts", workouts: [], removed: [] });
  assert.deepEqual(health.result, { there: 0, failed: 0 });
  const told = asked.length;
  await health.tell();
  assert.equal(asked.length, told, "the same isn't said twice");

  // Earlier ones on request. What Health didn't take is tried again.
  health.withEarlier();
  await health.tell();
  await health.tell();
  assert.deepEqual(health.result, { there: 0, failed: 1 });
  failing = false;
  await health.tell();
  assert.deepEqual(asked.at(-1), { ask: "workouts", workouts: [{ id: first, start: 1000, end: 2000 }], removed: [] });
  assert.deepEqual(health.result, { there: 1, failed: 0 });
  const done = asked.length;
  await health.tell();
  assert.equal(asked.length, done);
  assert.ok(changes > 0);

  // Turned off, it says nothing more, and on again it starts from then.
  health.turnOff();
  assert.equal(health.result, undefined);
  log.remove([first]);
  await health.tell();
  assert.equal(asked.length, done);
});
