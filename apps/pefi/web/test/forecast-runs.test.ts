// The forecasts of a device: who asks for the same shares one run, a run
// that nobody waits for is ended, only so many are worked out at once, and a
// finished one is remembered and kept. With made-up workers.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Job } from "../src/forecast/job.ts";
import { Kept } from "../src/forecast/kept.ts";
import { type Run, Runs } from "../src/forecast/runs.ts";
import { madeDevice, madeSaved, points, settled, setup } from "./forecast-fake.ts";

const job = (name: string) => (): Job => ({ book: { name } as never, given: { today: 0, tax: { rates: {}, tables: {} }, rates: {} }, params: {} });

/** Someone who waits for a forecast, and what they were told. */
function waiting(runs: Runs, key: string) {
  const told: Run[] = [];
  const stop = runs.watch(key, job(key), (run) => told.push(run));
  return { told, stop, last: () => told.at(-1)! };
}

test("two who ask for the same forecast share one run", async () => {
  const made = madeDevice();
  const runs = new Runs(made.device);
  const [a, b] = [waiting(runs, "k"), waiting(runs, "k")];
  assert.equal(made.started.length, 1);
  assert.equal(a.last().status, "running");
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: points(256) });
  assert.equal(a.last().points!.samples, 256);
  assert.equal(b.last().points, a.last().points);
  // One of them goes: the other still waits, so it runs on.
  a.stop();
  assert.equal(made.started[0]!.cancelled, false);
  made.time = 1234;
  made.started[0]!.send({ points: points(2000) });
  await made.started[0]!.finish();
  assert.equal(b.last().status, "done");
  assert.equal(b.last().tookMs, 1234);
  assert.equal(b.last().at, 1_800_000_001_234);
  assert.equal(a.told.some((run) => run.status === "done"), false, "whoever left hears nothing more");
});

test("a run that nobody waits for is ended, and the next one starts", () => {
  const made = madeDevice(1);
  const runs = new Runs(made.device);
  const first = waiting(runs, "first");
  const second = waiting(runs, "second");
  assert.equal(made.started.length, 1, "one at a time on this device");
  assert.equal(second.last().status, "waiting");
  first.stop();
  assert.equal(made.started[0]!.cancelled, true);
  assert.equal(made.started.length, 2);
  assert.deepEqual((made.started[1]!.job.book as unknown as { name: string }).name, "second");
  assert.equal(second.last().status, "running");
  // One that leaves while it waits its turn is never started.
  const third = waiting(runs, "third");
  third.stop();
  second.stop();
  assert.equal(made.started.length, 2);
  assert.equal(made.going.length, 0);
});

test("a cancelled run says nothing more, also when asked for again", async () => {
  const made = madeDevice();
  const runs = new Runs(made.device);
  const first = waiting(runs, "k");
  const old = made.started[0]!;
  first.stop();
  const second = waiting(runs, "k");
  assert.equal(made.started.length, 2, "it starts from the beginning");
  old.send({ points: points(512) });
  await settled();
  assert.equal(second.last().points, undefined);
  assert.equal(second.last().status, "running");
});

test("a finished forecast is remembered, and there at once for the next who asks", async () => {
  const made = madeDevice();
  const runs = new Runs(made.device);
  const first = waiting(runs, "k");
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: points(2000) });
  await made.started[0]!.finish();
  first.stop();
  assert.equal(runs.remembered("k")?.status, "done");
  const second = waiting(runs, "k");
  assert.equal(second.told.length, 1);
  assert.equal(second.last().status, "done");
  assert.equal(made.started.length, 1);
});

test("a failure is pefigo's text, and can be tried again", async () => {
  const made = madeDevice();
  const runs = new Runs(made.device);
  const a = waiting(runs, "k");
  made.started[0]!.send({ missing: [{ table: 32, year: 2026 }] });
  await made.started[0]!.fail("loading the Forecast: no tax table");
  assert.equal(a.last().status, "failed");
  assert.equal(a.last().error, "loading the Forecast: no tax table");
  assert.deepEqual(a.last().missing, [{ table: 32, year: 2026 }]);
  assert.equal(runs.remembered("k"), undefined);
  runs.again("k");
  assert.equal(made.started.length, 2);
  assert.equal(a.last().status, "running");
});

test("a finished forecast is kept on the device, and read from there by the next app", async () => {
  const made = madeDevice();
  const saved = madeSaved();
  const runs = new Runs(made.device, new Kept(saved, made.device.now));
  const a = waiting(runs, "k");
  assert.equal(a.last().status, "waiting", "the store is asked first");
  await settled();
  assert.equal(made.started.length, 1);
  made.started[0]!.send({ setup, missing: [] });
  made.time = 900;
  made.started[0]!.send({ points: points(2000, 7) });
  await made.started[0]!.finish();
  await settled();

  // The app opens again: nothing is remembered, and the store has it.
  const next = madeDevice();
  const later = new Runs(next.device, new Kept(saved, next.device.now));
  const b = waiting(later, "k");
  await settled();
  assert.equal(next.started.length, 0, "nothing is worked out");
  assert.equal(b.last().status, "done");
  assert.equal(b.last().kept, true);
  assert.equal(b.last().tookMs, 900);
  assert.deepEqual([...b.last().points!.series[0]!.mean], [7, 8]);
  assert.deepEqual(b.last().setup, setup);
  // Another forecast isn't there.
  const c = waiting(later, "other");
  await settled();
  assert.equal(next.started.length, 1);
  assert.equal(c.last().status, "running");
});

test("a forecast that lacked tax answers isn't kept", async () => {
  const made = madeDevice();
  const saved = madeSaved();
  const runs = new Runs(made.device, new Kept(saved));
  const a = waiting(runs, "k");
  await settled();
  made.started[0]!.send({ setup, missing: [{ table: 32, year: 2027 }] });
  made.started[0]!.send({ points: points(2000) });
  await made.started[0]!.finish();
  await settled();
  assert.equal(a.last().status, "done");
  assert.equal(saved.values.size, 0);
});

test("who leaves while the store is asked isn't given a run", async () => {
  const made = madeDevice();
  const runs = new Runs(made.device, new Kept(madeSaved()));
  const a = waiting(runs, "k");
  a.stop();
  await settled();
  assert.equal(made.started.length, 0);
});
