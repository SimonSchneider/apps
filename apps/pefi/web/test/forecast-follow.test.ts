// What one screen sees of its forecast while the data under it changes: the
// old result stays, what ran is ended, and the next starts a moment after the
// last change. With made-up workers and a clock that the test moves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Follow, SETTLE_MS, type Wanted } from "../src/forecast/follow.ts";
import type { Job } from "../src/forecast/job.ts";
import { Runs } from "../src/forecast/runs.ts";
import { madeDevice, points, setup } from "./forecast-fake.ts";

const wanted = (key: string): Wanted => ({ key, job: (): Job => ({ book: { key } as never, given: { today: 0, tax: { rates: {}, tables: {} }, rates: {} }, params: {} }) });
const keyOf = (job: Job): string => (job.book as unknown as { key: string }).key;

function screen() {
  const made = madeDevice();
  const runs = new Runs(made.device);
  let told = 0;
  const follow = new Follow(runs, made.after, () => told++);
  return { made, runs, follow, told: () => told };
}

test("the first forecast starts at once, and shows as it grows", async () => {
  const { made, follow } = screen();
  assert.equal(follow.view.running, false);
  follow.want(wanted("a"));
  assert.equal(made.started.length, 1);
  assert.equal(follow.view.running, true);
  assert.equal(follow.view.progress, 0);
  made.started[0]!.send({ setup, missing: [] });
  assert.equal(follow.view.setup, setup, "the history is there before any point");
  made.started[0]!.send({ points: points(500) });
  assert.equal(follow.view.progress, 0.25);
  assert.equal(follow.view.again, false);
  made.time = 420;
  made.started[0]!.send({ points: points(2000) });
  await made.started[0]!.finish();
  assert.equal(follow.view.running, false);
  assert.equal(follow.view.progress, 1);
  assert.equal(follow.view.tookMs, 420);
  assert.equal(follow.view.kept, false);
});

test("a change ends what runs and starts the next a moment after the last change", () => {
  const { made, follow } = screen();
  follow.want(wanted("a"));
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: points(500, 1) });
  // Three edits, each before the moment is over.
  follow.want(wanted("b"));
  assert.equal(made.started[0]!.cancelled, true, "the forecast of the old data is ended at once");
  assert.equal(follow.view.again, true);
  assert.equal(follow.view.running, true);
  assert.equal(follow.view.points!.series[0]!.mean[0], 1, "and its result stays on screen");
  made.pass(SETTLE_MS - 1);
  follow.want(wanted("c"));
  made.pass(SETTLE_MS - 1);
  follow.want(wanted("d"));
  made.pass(SETTLE_MS - 1);
  assert.equal(made.started.length, 1, "nothing starts while the edits go on");
  made.pass(1);
  assert.equal(made.started.length, 2);
  assert.equal(keyOf(made.started[1]!.job), "d", "only the last one is worked out");
  // The old result stays until the new one has points.
  made.started[1]!.send({ setup: { ...setup, max: "2029-01-01" }, missing: [] });
  assert.equal(follow.view.again, true);
  assert.equal(follow.view.setup, setup);
  made.started[1]!.send({ points: points(256, 2) });
  assert.equal(follow.view.again, false);
  assert.equal(follow.view.points!.series[0]!.mean[0], 2);
  assert.equal(follow.view.setup!.max, "2029-01-01");
});

test("going back to a forecast that is remembered needs no wait", async () => {
  const { made, follow } = screen();
  follow.want(wanted("a"));
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: points(2000, 1) });
  await made.started[0]!.finish();
  follow.want(wanted("b"));
  made.pass(SETTLE_MS);
  assert.equal(made.started.length, 2);
  follow.want(wanted("a"));
  assert.equal(made.started[1]!.cancelled, true);
  assert.equal(follow.view.again, false);
  assert.equal(follow.view.running, false);
  assert.equal(follow.view.points!.series[0]!.mean[0], 1);
  assert.equal(made.started.length, 2);
});

test("a forecast that fails takes the old result away, and says why", async () => {
  const { made, follow, runs } = screen();
  follow.want(wanted("a"));
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: points(2000) });
  await made.started[0]!.finish();
  follow.want(wanted("b"));
  made.pass(SETTLE_MS);
  await made.started[1]!.fail("loading the Forecast: no balances");
  assert.equal(follow.view.error, "loading the Forecast: no balances");
  assert.equal(follow.view.points, undefined);
  assert.equal(follow.view.running, false);
  follow.view.retry();
  assert.equal(made.started.length, 3);
  assert.equal(follow.view.running, true);
  assert.equal(runs.remembered("b"), undefined);
});

test("a screen that goes away ends its run and its wait", () => {
  const { made, follow, told } = screen();
  follow.want(wanted("a"));
  follow.want(wanted("b"));
  follow.close();
  const before = told();
  made.pass(SETTLE_MS);
  assert.equal(made.started.length, 1);
  assert.equal(made.started[0]!.cancelled, true);
  assert.equal(told(), before, "and it isn't drawn again");
});

test("with nothing asked for, nothing is shown or run", () => {
  const { made, follow } = screen();
  follow.want(wanted("a"));
  made.started[0]!.send({ setup, missing: [] });
  follow.want(undefined);
  assert.equal(made.started[0]!.cancelled, true);
  assert.equal(follow.view.setup, undefined);
  assert.equal(follow.view.running, false);
  // What is asked for after that is a first one again.
  follow.want(wanted("b"));
  assert.equal(made.started.length, 2);
});

test("days that come one by one count as progress too", () => {
  const { made, follow } = screen();
  follow.want(wanted("a"));
  made.started[0]!.send({ setup, missing: [] });
  made.started[0]!.send({ points: { ...points(2000), reported: 1, done: false } });
  assert.equal(follow.view.progress, 0.5);
});
