import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { forHealth, Health, plan, type InHealth, type Watch } from "../src/health.ts";
import { device, FakeServer } from "./server.ts";

/** What localStorage does, for one test. */
function keeper() {
  const kept = new Map<string, string>();
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
}

type Message = { ask: string; id?: string; start?: number; end?: number; save?: boolean };

/** Stands in for the app for iPhone, with what's in Apple Health and what the watch does. */
function phone() {
  const it = {
    asked: [] as Message[],
    allowed: true,
    /** What Health has. */
    inHealth: [] as InHealth[],
    /** Whether saving works. */
    saves: true,
    /** Whether there's a watch with the app on it, and whether the phone hears from it once it records. */
    paired: true,
    heard: true,
    watch: { state: "no" } as Watch,
    /** What the watch did with its last recording. */
    ended: undefined as "saved" | "discarded" | undefined,
    ask: async (message: object): Promise<unknown> => {
      const m = message as Message;
      it.asked.push(m);
      switch (m.ask) {
        case "allow":
          return { allowed: it.allowed };
        case "list":
          return { workouts: it.inHealth };
        case "save":
          if (!it.saves) throw new Error("the phone is locked");
          it.inHealth = [...it.inHealth.filter((w) => w.id !== m.id), { id: m.id!, start: m.start!, end: m.end!, by: "phone" }];
          return {};
        case "delete":
          it.inHealth = it.inHealth.filter((w) => w.id !== m.id);
          return {};
        case "record":
          if (!it.paired) throw new Error("no Apple Watch");
          it.watch = { state: it.heard ? "yes" : "starting" };
          return {};
        case "stop":
          if (it.watch.state !== "yes") {
            it.watch = { state: "no" };
            return { stopped: false };
          }
          it.watch = { state: "no" };
          it.ended = m.save ? "saved" : "discarded";
          return { stopped: true };
        case "recording":
          return it.watch;
        default:
          throw new Error(`unknown: ${m.ask}`);
      }
    },
    did: (ask: string): Message[] => it.asked.filter((m) => m.ask === ask),
  };
  return it;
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

test("Health gets each finished workout once, and the watch's recording counts for it", () => {
  const hour = 3600_000;
  const a = { id: "a", start: 10 * hour, end: 11 * hour };
  const b = { id: "b", start: 20 * hour, end: 21 * hour };
  const wanted = { workouts: [a, b], removed: ["gone", "never-saved"] };

  // Nothing there: both are saved.
  assert.deepEqual(plan(wanted, []), { save: [a, b], remove: [], there: 0, waiting: false });

  // What the phone saved is left, also when the times come back a hair off. A deleted one goes.
  const saved = (w: typeof a, by = 0): InHealth => ({ id: w.id, start: w.start + by, end: w.end + by, by: "phone" });
  assert.deepEqual(plan(wanted, [saved(a, 0.4), saved(b), { id: "gone", start: 1, end: 2, by: "phone" }]), { save: [], remove: ["gone"], there: 2, waiting: false });

  // Moved here, or saved twice: saved again, which replaces what's there.
  assert.deepEqual(plan(wanted, [saved(a, 5 * 60_000), saved(b), saved(b)]).save, [a, b]);

  // The watch recorded most of a, a little later than it began here: nothing of the phone's is needed, and what it saved before goes.
  const watch: InHealth = { start: a.start + 20_000, end: a.end - 60_000, by: "watch" };
  assert.deepEqual(plan(wanted, [watch, saved(b)]), { save: [], remove: [], there: 2, waiting: false });
  assert.deepEqual(plan(wanted, [watch, saved(a), saved(b)]), { save: [], remove: ["a"], there: 2, waiting: false });
  // So does a workout of another app, such as Apple's own on the watch.
  assert.deepEqual(plan(wanted, [{ ...watch, by: "other" }, saved(b)]).save, []);
  // But not a walk that ended as it began, or someone else's id.
  const walk: InHealth = { start: a.start - hour, end: a.start + 10 * 60_000, by: "other", id: "a" };
  assert.deepEqual(plan(wanted, [walk, saved(b)]).save, [a]);

  // While the watch is about to save a, the phone waits with its own, unless the watch's is there already.
  assert.deepEqual(plan(wanted, [], "a"), { save: [b], remove: [], there: 0, waiting: true });
  assert.deepEqual(plan(wanted, [watch], "a"), { save: [b], remove: [], there: 1, waiting: false });
});

test("the phone saves what's finished since it was turned on, once, and tries again what didn't work", async () => {
  const { log } = await device(new FakeServer());
  const first = log.put("session", { startedAt: 100_000, endedAt: 200_000 });
  const app = phone();
  const health = new Health(app.ask, log, "someone", keeper());
  let changes = 0;
  health.subscribe(() => changes++);

  // Nothing is asked before it's turned on, and it isn't if Health refuses.
  app.allowed = false;
  await health.sync();
  assert.equal(await health.turnOn(), false);
  assert.equal(health.since, undefined);
  assert.deepEqual(app.asked, [{ ask: "allow" }]);

  // From then on, only what ends later is saved.
  app.allowed = true;
  assert.equal(await health.turnOn(), true);
  assert.ok(health.since! > 200_000);
  await health.sync();
  assert.deepEqual(health.result, { there: 0, failed: 0 });
  assert.deepEqual(app.did("save"), []);
  const lists = app.did("list").length;
  await health.sync(false);
  assert.equal(app.did("list").length, lists, "Health isn't asked again when nothing changed here");

  // Earlier ones on request. What Health didn't take is tried again, and the reason is kept.
  app.saves = false;
  health.withEarlier();
  await health.sync(false);
  assert.deepEqual(health.result, { there: 0, failed: 1 });
  assert.equal(health.problem, "Apple Health: the phone is locked");
  app.saves = true;
  await health.sync(false);
  assert.deepEqual(app.inHealth, [{ id: first, start: 100_000, end: 200_000, by: "phone" }]);
  assert.deepEqual(health.result, { there: 1, failed: 0 });
  assert.equal(health.problem, undefined);
  const saves = app.did("save").length;
  await health.sync();
  assert.equal(app.did("save").length, saves, "what's there isn't saved again");

  // One that's moved is replaced, and a deleted one is deleted there.
  log.put("session", { id: first, startedAt: 50_000, endedAt: 200_000 });
  await health.sync(false);
  assert.deepEqual(app.inHealth, [{ id: first, start: 50_000, end: 200_000, by: "phone" }]);
  log.remove([first]);
  await health.sync(false);
  assert.deepEqual(app.inHealth, []);
  assert.deepEqual(health.result, { there: 0, failed: 0 });
  assert.ok(changes > 0);

  // An app that doesn't know what it's asked is a problem to read, and nothing more.
  app.ask = async () => Promise.reject(new Error("unknown: list"));
  const old = new Health(app.ask, log, "someone else", keeper());
  old.withEarlier();
  await old.sync();
  assert.equal(old.result, undefined);
  assert.equal(old.problem, "Apple Health: unknown: list");

  // Turned off, it asks nothing more.
  health.turnOff();
  const asked = app.asked.length;
  await health.sync();
  assert.equal(app.asked.length, asked);
  assert.equal(health.result, undefined);
});

test("a workout that begins here is recorded on Apple Watch, and the phone saves none of its own for it", async () => {
  const { log } = await device(new FakeServer());
  const app = phone();
  const health = new Health(app.ask, log, "someone", keeper());
  const said: string[] = [];
  health.say = (text) => said.push(text);
  let now = 1_000_000;
  health.now = () => now;
  await health.turnOn();

  // One that began a while ago isn't started on the watch, as when the app opens in the middle of it.
  const old = log.put("session", { startedAt: now - 10 * 60_000, endedAt: null });
  await health.sync();
  assert.deepEqual(app.did("record"), []);
  log.put("session", { id: old, endedAt: now });
  await health.sync();
  assert.equal(app.inHealth.length, 1);

  // One that begins now is, once.
  now += 60_000;
  const id = log.put("session", { startedAt: now, endedAt: null });
  await health.sync();
  await health.sync();
  assert.equal(app.did("record").length, 1);
  assert.deepEqual(health.watch, { state: "yes" });

  // It ends when the workout does. The phone waits for the watch's workout, and saves none when it's there.
  now += 30 * 60_000;
  log.put("session", { id, endedAt: now });
  await health.sync();
  assert.equal(app.ended, "saved");
  assert.deepEqual(health.watch, { state: "no" });
  assert.equal(app.inHealth.length, 1, "nothing of the phone's yet");
  app.inHealth.push({ start: now - 30 * 60_000 + 5000, end: now + 2000, by: "watch" });
  await health.sync();
  assert.equal(app.inHealth.length, 2);
  assert.deepEqual(health.result, { there: 2, failed: 0 });
  assert.deepEqual(said, []);

  // A workout that's thrown away takes the watch's recording with it.
  now += 60_000;
  const thrown = log.put("session", { startedAt: now, endedAt: null });
  await health.sync();
  assert.deepEqual(health.watch, { state: "yes" });
  log.remove([thrown]);
  await health.sync();
  assert.equal(app.ended, "discarded");
  assert.equal(app.inHealth.length, 2);

  // A workout that was started on the watch is left to the watch.
  app.watch = { state: "yes", heartRate: 90 };
  const stops = app.did("stop").length;
  await health.sync();
  assert.deepEqual(health.watch, { state: "yes", heartRate: 90 });
  assert.equal(app.did("stop").length, stops);
  health.turnOff();
});

test("without a watch, or without word from it, the phone saves the workout itself", async () => {
  const { log } = await device(new FakeServer());
  const app = phone();
  const health = new Health(app.ask, log, "someone", keeper());
  const said: string[] = [];
  health.say = (text) => said.push(text);
  let now = 1_000_000;
  health.now = () => now;
  await health.turnOn();

  // No watch: said where it can be read, asked once, and the workout is saved as before.
  app.paired = false;
  const first = log.put("session", { startedAt: now, endedAt: null });
  await health.sync();
  await health.sync();
  assert.equal(app.did("record").length, 1);
  assert.equal(health.problem, "Apple Watch: no Apple Watch");
  now += 60_000;
  log.put("session", { id: first, endedAt: now });
  await health.sync();
  assert.deepEqual(app.inHealth, [{ id: first, start: now - 60_000, end: now, by: "phone" }]);
  assert.deepEqual(said, []);

  // The watch started, but the phone never heard from it, so it can't end it: the person is told to.
  app.paired = true;
  app.heard = false;
  now += 60_000;
  const second = log.put("session", { startedAt: now, endedAt: null });
  await health.sync();
  assert.deepEqual(health.watch, { state: "starting" });
  now += 20 * 60_000;
  log.put("session", { id: second, endedAt: now });
  await health.sync();
  assert.deepEqual(said, ["Apple Watch couldn’t be reached. End the workout there too."]);
  assert.equal(app.inHealth.length, 1, "the phone waits for the watch's workout");

  // When it doesn't come in time the phone saves its own, which goes again once the watch's is there.
  now += 60_000;
  await health.sync();
  assert.equal(app.inHealth.length, 2);
  app.inHealth.push({ start: now - 21 * 60_000, end: now + 5 * 60_000, by: "watch" });
  await health.sync();
  assert.deepEqual(
    app.inHealth.map((w) => w.by),
    ["phone", "watch"],
  );
  assert.deepEqual(health.result, { there: 2, failed: 0 });
  health.turnOff();
});
