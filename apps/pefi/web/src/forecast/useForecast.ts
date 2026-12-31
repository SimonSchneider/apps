// The forecast on a screen. Every screen that shows one asks here.
import { useEffect, useRef, useState } from "preact/hooks";
import { plainOf, useHousehold, wantTax } from "../model/useHousehold.ts";
import { taxTables } from "../tax/device.ts";
import { VERSION, forecasts } from "./device.ts";
import { Follow, type Forecast, type Wanted } from "./follow.ts";
import type { Asked } from "./job.ts";
import { forecastKey } from "./key.ts";

export type { Forecast } from "./follow.ts";
export type { Asked, Line, Points } from "./job.ts";

// The tax answers the device has are read when the app starts. A forecast that is asked for before that waits for them,
// so that it isn't worked out without them and then again with them.
let taxRead = false;
void taxTables.opened.then(() => (taxRead = true));

function useTaxRead(): boolean {
  const [read, setRead] = useState(taxRead);
  useEffect(() => {
    if (!read) void taxTables.opened.then(() => setRead(true));
  }, []);
  return read;
}

const after = (ms: number, work: () => void): (() => void) => {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
};

/**
 * The forecasts of the open economy that are asked for, in their order, as
 * far as each is worked out. Nothing is asked for in the place of an
 * undefined.
 *
 * - The same data and the same question give the same forecast on every
 *   device: the seed is 0 unless `params.seed` says otherwise.
 * - Screens that ask for the same forecast share one run, in a Web Worker.
 *   A screen that goes away ends what nobody else waits for.
 * - A finished forecast is kept on the device, by what it was worked out
 *   from, and is there at once the next time.
 * - When the data or the question changes, what ran is ended and the next
 *   starts a moment after the last change. Until it has a result, the old
 *   one stays, with `again` set.
 * - Tax answers that were missing are fetched, and the forecast is worked
 *   out again when they have come.
 */
export function useForecasts(asked: readonly (Asked | undefined)[]): Forecast[] {
  const h = useHousehold();
  const read = useTaxRead();
  const [, render] = useState(0);
  const follows = useRef<Follow[]>([]);
  const made = h && read ? plainOf(h) : undefined;
  const wanted = asked.map((a): Wanted | undefined => (made && a ? { key: forecastKey(made, a, VERSION), job: () => ({ ...made, params: a.params, ...(a.band !== undefined && { band: a.band }) }) } : undefined));
  const list = follows.current;
  while (list.length < wanted.length) list.push(new Follow(forecasts, after, () => render((n) => n + 1)));
  const keys = wanted.map((w) => w?.key ?? "").join(" ");
  useEffect(() => {
    // Those that are no longer asked for end, and the others hear what is wanted now.
    for (const follow of list.splice(wanted.length)) follow.close();
    list.forEach((follow, i) => follow.want(wanted[i]));
  }, [keys]);
  useEffect(
    () => () => {
      for (const follow of list.splice(0)) follow.close();
    },
    [],
  );
  const views = wanted.map((_, i) => list[i]!.view);
  const missing = views.flatMap((view) => view.missing);
  useEffect(() => {
    if (missing.length > 0) wantTax(missing);
  }, [missing.map((question) => JSON.stringify(question)).join(" ")]);
  return views;
}

/** One forecast of the open economy: see `useForecasts`. Nothing is asked for while `asked` is undefined. */
export function useForecast(asked: Asked | undefined): Forecast {
  return useForecasts([asked])[0]!;
}
