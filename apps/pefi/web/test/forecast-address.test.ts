// The Forecast page's address: pefigo's parameters, the Events placed
// otherwise for one view, and what the engine is asked for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bounds } from "../src/calc/plans/index.ts";
import { DEFAULTS, addressOf, durationError, eventDates, paramsOf, placed, placingOf, viewIn } from "../src/screens/future/forecast/address.ts";
import { ownerBook } from "./calc-cases-owner.ts";

const book = ownerBook();
const event = (name: string) => book.event.find((e) => e.name === name)!;
const [car, yearOff] = [event("New car"), event("A year off")];

test("without anything in the address the page is pefigo's: a year, 2,000 samples, 80 %, the 28th of every month, by Account Type", () => {
  assert.deepEqual(viewIn(""), DEFAULTS);
  assert.deepEqual(DEFAULTS, { group: "type", duration: "1y", samples: 2000, band: 0.8, interval: "*-*-28", history: "same", compare: false, with: [], without: [], at: {} });
  assert.equal(addressOf(DEFAULTS), "/future/forecast");
  assert.deepEqual(paramsOf(DEFAULTS, undefined), { duration: 365, interval: "*-*-28", groupBy: "type", samples: 2000, quantiles: bounds(0.8) });
  const [low, high] = bounds(0.8) as [number, number];
  assert.ok(Math.abs(low - 0.1) < 1e-12 && Math.abs(high - 0.9) < 1e-12);
});

test("a view is its address, and the address gives the view back", () => {
  const view = { ...DEFAULTS, group: "total" as const, duration: "1y6m", samples: 500, band: 0.5, interval: "*-01-01", history: "all" as const, compare: true, with: [yearOff.id], without: [car.id], at: { [event("Move").id]: "2029-03-01" } };
  const address = addressOf(view);
  assert.match(address, /^\/future\/forecast\?group=total&duration=1y6m&samples=500&band=0\.5&interval=/);
  assert.ok(address.includes(`with=${yearOff.id}`) && address.includes(`without=${car.id}`) && address.includes("history=all") && address.includes("compare=1"));
  assert.deepEqual(viewIn(address.slice(address.indexOf("?"))), view);
  // Only what isn't the default is in it.
  assert.equal(addressOf({ ...DEFAULTS, samples: 100 }), "/future/forecast?samples=100");
});

test("what an address can't mean has pefigo's default", () => {
  const view = viewIn("?group=everything&duration=soon&samples=0&band=2&interval=daily&history=some&compare=yes&at=nothing&at=x.2026-02-30");
  assert.deepEqual(view, DEFAULTS);
  assert.equal(viewIn("?samples=100000").samples, 100000);
  assert.equal(viewIn("?samples=100001").samples, 2000);
  assert.equal(viewIn("?samples=1.5").samples, 2000);
  assert.equal(viewIn("?band=0").band, 0);
  assert.equal(viewIn("?duration=6m").duration, "6m");
  assert.equal(viewIn("?duration=0d").duration, "1y");
  assert.equal(viewIn("?group=none").group, "none");
});

test("a duration is one of pefigo's, of at least a day", () => {
  assert.equal(durationError("1y"), undefined);
  assert.equal(durationError(" 1y6m "), undefined);
  assert.match(durationError("a year")!, /isn’t a duration/);
  assert.match(durationError("0d")!, /at least a day/);
});

test("an Event is placed one way in a view: counted, left out or on another date", () => {
  let view = placed(DEFAULTS, car.id, { how: "out" });
  assert.deepEqual(placingOf(view, car.id), { how: "out" });
  view = placed(view, car.id, { how: "at", date: "2030-01-01" });
  assert.deepEqual(view.without, []);
  assert.deepEqual(placingOf(view, car.id), { how: "at", date: "2030-01-01" });
  view = placed(view, car.id, { how: "in" });
  assert.deepEqual([view.with, view.at], [[car.id], {}]);
  view = placed(view, car.id, { how: "stored" });
  assert.deepEqual(view, DEFAULTS);
  assert.deepEqual(placingOf(view, car.id), { how: "stored" });
  // The address names it once: a date wins over counting it, and counting over leaving out.
  assert.deepEqual(placingOf(viewIn(`?with=${car.id}&without=${car.id}`), car.id), { how: "in" });
  assert.deepEqual(placingOf(viewIn(`?with=${car.id}&at=${car.id}.2030-01-01`), car.id), { how: "at", date: "2030-01-01" });
});

test("the forecast is asked for only what a view changes of the plans", () => {
  // ?with= of an Event that isn't planned counts it on its own date.
  assert.deepEqual(eventDates(viewIn(`?with=${yearOff.id}`), book), { [yearOff.id]: yearOff.date });
  // Leaving out a planned one, and moving one.
  assert.deepEqual(eventDates(viewIn(`?without=${car.id}&at=${yearOff.id}.2031-05-01`), book), { [car.id]: null, [yearOff.id]: "2031-05-01" });
  // What the plans have anyway changes nothing, and neither does an Event that isn't there.
  assert.equal(eventDates(viewIn(`?with=${car.id}&without=${yearOff.id}&at=${event("Move").id}.${event("Move").date}&with=gone`), book), undefined);
  assert.equal(eventDates(DEFAULTS, book), undefined);
  const events = eventDates(viewIn(`?with=${yearOff.id}`), book);
  assert.deepEqual(paramsOf(viewIn("?band=0&group=total"), events), { duration: 365, interval: "*-*-28", groupBy: "total", samples: 2000, quantiles: [], events });
});
