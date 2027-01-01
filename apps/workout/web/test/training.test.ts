import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { Training } from "../src/training.ts";
import { device, FakeServer } from "./server.ts";

const HOUR = 3_600_000;

/** What a device keeps outside the log, as localStorage does. */
function keeper() {
  const kept = new Map<string, string>();
  return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
}

async function training(): Promise<Training> {
  return new Training((await device(new FakeServer())).log, keeper());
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

test("a second tap on Log is a slip, and a logged set can be taken back", async () => {
  const t = await training();
  t.start(null);
  t.choose("Squat");
  const session = t.active()!;
  const first = t.draftFor(session, "ex-squat");
  t.dial(first, { weight: 80, reps: 3 });
  assert.equal(t.logSet(session, "ex-squat", first, 1000), true);
  assert.equal(t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"), 1300), false, "too soon after the first");
  assert.equal(t.sets().length, 1);
  assert.deepEqual([t.said?.what, t.said?.set], ["Logged", "80 × 3"]);
  // Someone who changed the weight in between means it.
  const second = t.draftFor(session, "ex-squat");
  t.dial(second, { weight: 82.5 });
  assert.equal(t.logSet(session, "ex-squat", second, 1400), true);
  assert.equal(t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"), 2000), true, "half a second later");
  assert.deepEqual(t.sets().map((s) => s.weight).sort(), [80, 82.5, 82.5]);

  t.dial(t.draftFor(session, "ex-squat"), { weight: 90, reps: 1, warmup: true, manual: true });
  t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"), 3000);
  t.unsay();
  assert.equal(t.sets().length, 3);
  assert.equal(t.said, undefined);
  const { weight, reps, warmup } = t.draftFor(session, "ex-squat");
  assert.deepEqual({ weight, reps, warmup }, { weight: 90, reps: 1, warmup: true }, "as it was dialled in");
  assert.equal(t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"), 3100), true, "right after Undo");
});

test("what isn't logged yet is kept on the device until the workout ends", async () => {
  const { log } = await device(new FakeServer());
  const device1 = keeper();
  const t = new Training(log, device1);
  t.start(null);
  t.choose("Squat");
  const session = t.active()!;
  t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"));
  t.dial(t.draftFor(session, "ex-squat"), { weight: 77.5 });
  t.choose("Row");
  t.choose("Press");
  t.switchTo("ex-row");
  t.dial(t.draftFor(session, "ex-row"), { weight: 40, warmup: true, manual: true });

  // The app is closed and opened again.
  const again = new Training(log, device1);
  assert.equal(again.current(session), "ex-row", "not the exercise of the last set");
  const draft = again.draftFor(session, "ex-row");
  assert.deepEqual([draft.weight, draft.warmup, draft.manual], [40, true, true]);
  assert.deepEqual(again.neighbours(session, "ex-row"), { previousId: "ex-squat", nextId: "ex-press" });
  again.switchTo("ex-squat");
  assert.equal(again.draftFor(session, "ex-squat").weight, 77.5);

  // It's of that workout only.
  assert.equal(new Training((await device(new FakeServer())).log, device1).exerciseId, undefined);
  assert.equal(again.finish(session), true);
  assert.equal(device1.kept.size, 0);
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
  // It's at another exercise than that of its last set, with something dialled in.
  t.choose("Row");
  t.dial(t.draftFor(session, "ex-row"), { weight: 42.5 });
  const { undo } = t.discard(session);
  assert.deepEqual([t.sessions(), t.sets()], [[], []]);
  undo();
  assert.deepEqual(t.active(), session);
  assert.deepEqual(t.sets(), sets);
  assert.equal(t.current(session), "ex-row", "it goes on where it was");
  assert.equal(t.draftFor(session, "ex-row").weight, 42.5);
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

test("what was just done is said for ten seconds, and waits while someone is on it", async () => {
  const t = await training();
  t.start(null);
  t.choose("Squat");
  const session = t.active()!;
  t.logSet(session, "ex-squat", t.draftFor(session, "ex-squat"));
  const at = t.said!.at;
  assert.equal(t.saying(at + 9_000)?.what, "Logged");
  assert.equal(t.saying(at + 10_000), undefined);

  // Held, it stays past its time, and let go of it has its whole time again.
  t.hold(true, at + 9_000);
  assert.equal(t.saying(at + 30_000)?.what, "Logged");
  t.hold(false, at + 30_000);
  assert.equal(t.saying(at + 39_000)?.what, "Logged");
  assert.equal(t.saying(at + 40_000), undefined);
  // Not for ever, with a pointer left lying on it.
  t.hold(true, at + 39_000);
  assert.equal(t.saying(at + 60_000), undefined);
  // What's gone isn't brought back by touching where it was.
  t.hold(false, at + 61_000);
  assert.equal(t.saying(at + 61_000), undefined);
});
