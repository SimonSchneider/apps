// The Forecast page: pefigo's parameters, which apply at once and are in the
// address, the forecast worked out in a Web Worker, Events placed otherwise
// for one view, and the two ways of sampling next to each other. The
// forecasts here are small.
import { expect, test, type Page } from "@playwright/test";
import { amount, num, shortDate } from "../web/src/ui/format.ts";
import { places, signIn, sizes, synced, unique, written } from "./helpers.ts";
import { has, importCase, reference } from "./reference.ts";

/** 13 accounts of 4 Account Types, 2 planned Events and one that isn't: Nytt jobb, on 31 October 2027. It is 28 February 2026. */
const CASE = "generated/78";

const main = (page: Page) => page.getByRole("region", { name: "Forecast", exact: true });
const status = (page: Page) => main(page).getByRole("status");
const params = (page: Page) => page.getByRole("region", { name: "Parameters" });
const events = (page: Page) => page.getByRole("region", { name: "Events in this view" });
const asked = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** The forecast is finished with so many futures. */
const finished = (page: Page, samples: number) => expect(status(page)).toContainText(has(`${num(samples)} futures in `));

async function type(page: Page, label: string, text: string): Promise<void> {
  const field = params(page).getByLabel(label, { exact: true });
  await field.fill(text);
  await field.blur();
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the Forecast page starts as pefigo's, works in a Web Worker, and its parameters apply at once and are in the address", async ({ page }) => {
      const c = reference(CASE);
      await importCase(page, c);
      const worker = page.waitForEvent("worker");
      const script = page.waitForResponse(/\/assets\/worker-[A-Z0-9]+\.js$/);
      await page.goto("/future/forecast");
      await expect(page.getByRole("heading", { level: 1, name: "Forecast" })).toBeVisible();

      // The page took the app's worker script from this server when it opened, and starts every worker from that copy.
      expect((await worker).url()).toMatch(/^blob:/);
      const served = await script;
      expect(served.ok()).toBe(true);
      expect(served.headers()["content-type"]).toContain("javascript");
      // Read as the page reads it: when the service worker answers, Playwright has no body for the response itself.
      expect(await page.evaluate(async (url) => (await (await fetch(url)).text()).length, served.url())).toBeGreaterThan(10_000);

      // pefigo's defaults: by Account Type, a year, 2,000 samples, the middle 80 %, the 28th of every month.
      await finished(page, 2000);
      await expect(status(page)).toContainText("on this device");
      await expect(params(page).getByLabel("A line for each")).toHaveValue("type");
      await expect(params(page).getByLabel("Duration", { exact: true })).toHaveValue("1y");
      await expect(params(page).getByLabel("Samples", { exact: true })).toHaveValue(/^2\s?000$/);
      await expect(params(page).getByLabel("Band", { exact: true })).toHaveValue("80");
      await expect(params(page).getByLabel("A point: day")).toHaveValue("28");
      expect(new URL(page.url()).search).toBe("");
      // A line for every Account Type, each with its history and its forecast, and the band.
      for (const type of c.export.tables["account_type"]!) await expect(main(page).locator(".chart-legend-name").filter({ hasText: new RegExp(`^${type.name}$`) })).toHaveCount(1);
      await expect(main(page).getByText(has("80 % of outcomes"))).toBeVisible();
      // Today is marked, and the planned Event of the year ahead is in the list of dates.
      await expect(main(page).locator(".forecast-dates summary")).toHaveText(/^1 Event/);
      await main(page).locator(".forecast-dates summary").click();
      await expect(main(page).locator(".forecast-dates").getByRole("listitem")).toHaveText([has(`FlyttEvent${shortDate("2026-05-19")}`)]);

      // Everything together: one line, the Net Worth.
      await params(page).getByLabel("A line for each").selectOption("total");
      await expect.poll(() => asked(page, "group")).toBe("total");
      await expect(main(page).locator(".chart-readout")).toContainText("Net worth");
      await expect(main(page).locator(".chart-legend-name")).toHaveCount(0);
      await finished(page, 2000);

      // Fewer samples, a shorter time, no band, and a point on the first of the month.
      await type(page, "Samples", "300");
      await expect.poll(() => asked(page, "samples")).toBe("300");
      await finished(page, 300);
      await type(page, "Duration", "6m");
      await expect.poll(() => asked(page, "duration")).toBe("6m");
      await type(page, "Band", "0");
      await expect.poll(() => asked(page, "band")).toBe("0");
      await expect(main(page).getByText(/of outcomes/)).toHaveCount(0);
      await params(page).getByLabel("A point: day").selectOption("1");
      await expect.poll(() => asked(page, "interval")).toBe("*-*-01");
      await finished(page, 300);

      // What isn't a duration says so, and the forecast stays as it is.
      await type(page, "Duration", "soon");
      await expect(params(page).getByRole("alert")).toContainText("That isn’t a duration.");
      expect(asked(page, "duration")).toBe("6m");

      // The address is the view: loaded again, it is the same one.
      await page.reload();
      await expect(params(page).getByLabel("A line for each")).toHaveValue("total");
      await expect(params(page).getByLabel("Duration", { exact: true })).toHaveValue("6m");
      await expect(params(page).getByLabel("Samples", { exact: true })).toHaveValue("300");
      await expect(params(page).getByLabel("Band", { exact: true })).toHaveValue("0");
      await expect(params(page).getByLabel("A point: day")).toHaveValue("1");
      await finished(page, 300);
      // The way back is to the Future.
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/future$/);
    });
  });
}

test("an Event that isn't planned is counted for one view, with and without it side by side, and nothing stored changes", async ({ page }) => {
  await importCase(page, reference(CASE));
  await page.goto("/future/forecast?group=total&duration=2y&samples=200&interval=*-*-01");
  await finished(page, 200);
  const stored = (await written(page)).length;
  await expect(page.getByRole("region", { name: /and as planned$/ })).toHaveCount(0);

  // Nytt jobb isn't planned, so the plans leave it out. Counted on its date, the page shows both forecasts.
  await expect(events(page).getByLabel("Nytt jobb", { exact: true })).toHaveValue("stored");
  await events(page).getByLabel("Nytt jobb", { exact: true }).selectOption("in");
  await expect.poll(() => asked(page, "with")).not.toBeNull();
  const both = page.getByRole("region", { name: "With Nytt jobb, and as planned" });
  await expect(both.locator(".chart-legend-name")).toHaveText(["Planned", "With it"]);
  await expect(both.getByRole("status")).toContainText(has("200 futures in "));
  await expect(both.locator("dl")).toContainText(/As planned, on \d+\s\w+\s2028/);
  await expect(both.locator("dl")).toContainText("With Nytt jobb");
  await expect(both.locator("dl")).toContainText("The difference");
  // Its date is marked in the chart's list now.
  await expect(main(page).locator(".forecast-dates summary")).toContainText("1 Special Date and 3 Events");
  await main(page).locator(".forecast-dates summary").click();
  await expect(main(page).locator(".forecast-dates").getByRole("listitem").filter({ hasText: "Nytt jobb" })).toContainText(has(shortDate("2027-10-31")));

  // The address alone asks for the same: what an Event's page links to.
  const address = `/future/forecast?with=${asked(page, "with")}&samples=200`;
  await page.goto(address);
  await expect(page.getByRole("region", { name: "With Nytt jobb, and as planned" }).getByRole("status")).toContainText(has("200 futures in "));
  await expect(events(page).getByLabel("Nytt jobb", { exact: true })).toHaveValue("in");

  // A planned one left out as well, and one moved: the view is no longer about one Event.
  await events(page).getByLabel("Barn", { exact: true }).selectOption("out");
  await expect.poll(() => asked(page, "without")).not.toBeNull();
  await expect(page.getByRole("region", { name: "This view, and as planned" })).toBeVisible();
  await events(page).getByLabel("Flytt", { exact: true }).selectOption("at");
  const moved = events(page).getByLabel("Flytt, in this view on");
  await expect(moved).toBeVisible();
  await moved.fill("2026-09-01");
  await moved.blur();
  await expect.poll(() => asked(page, "at")).toMatch(/\.2026-09-01$/);
  await expect(page.getByRole("region", { name: "This view, and as planned" }).getByRole("status")).toContainText(has("200 futures in "));

  // Back to the plans, and nothing was written: it was for this view only.
  await events(page).getByRole("button", { name: "Back to the plans as they are" }).click();
  await expect.poll(() => new URL(page.url()).search).toBe("?samples=200");
  await expect(page.getByRole("region", { name: /and as planned$/ })).toHaveCount(0);
  expect((await written(page)).length).toBe(stored);
});

test("the two ways of sampling are worked out next to each other, eight times each, and both show", async ({ page }) => {
  test.slow();
  await importCase(page, reference(CASE));
  await page.goto("/future/forecast?group=total&duration=3m&samples=100&interval=*-*-01");
  await finished(page, 100);
  const compare = page.getByRole("region", { name: "The two ways of sampling" });
  await expect(compare).toContainText("pefi follows each sample as one future");
  await expect(compare.getByRole("table")).toHaveCount(0);

  await compare.getByRole("switch", { name: "Work both out" }).check();
  await expect.poll(() => asked(page, "compare")).toBe("1");
  await expect(compare.getByRole("status")).toContainText("16 runs of 100 samples on this device", { timeout: 120_000 });

  // Both ways are in the chart and in the table, each with its first run, its band, and how much its eight runs differ.
  await expect(compare.locator(".chart-legend-name")).toHaveText(["Followed", "Redrawn"]);
  await expect(compare.locator(".chart-others path")).toHaveCount(14);
  const table = compare.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText([/^On \d+\s\w+\s2026$/, /^Followed\s*pefi$/, /^Redrawn\s*pefigo’s way$/]);
  const cells = (name: string) => table.getByRole("row", { name: new RegExp(`^${name}`) }).getByRole("cell");
  await expect(cells("The first run’s mean")).toHaveText([/\d\skr$/, /\d\skr$/]);
  await expect(cells("Its band")).toHaveText([/\d/, /\d/]);
  await expect(cells("The means of 8 runs")).toHaveText([/\d/, /\d/]);
  await expect(cells("They differ by")).toHaveText([/^(± \d+(,\d+)?\s%|\d.*kr)$/, /^(± \d+(,\d+)?\s%|\d.*kr)$/]);
  await expect(cells("A run takes")).toHaveText([/\ss$/, /\ss$/]);
  // And it says plainly what the redrawn runs are.
  await expect(compare).toContainText("Redrawn runs here use pefi’s random numbers, not pefigo’s own.");

  // Switched off, it is gone from the page and the address.
  await compare.getByRole("switch", { name: "Work both out" }).uncheck();
  await expect.poll(() => asked(page, "compare")).toBeNull();
  await expect(compare.getByRole("table")).toHaveCount(0);
});

/** How many finished forecasts each of the app's databases on the device keeps, by the database's name. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = fail)));
    const found: Record<string, number> = {};
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith("pefi-")) continue;
      const db = await wait(indexedDB.open(name));
      const keys = db.objectStoreNames.contains("meta") ? await wait(db.transaction("meta").objectStore("meta").getAllKeys()) : [];
      db.close();
      const forecasts = keys.filter((key) => /^forecast-\d+$/.test(String(key))).length;
      if (forecasts > 0) found[name] = forecasts;
    }
    return found;
  });

test("someone signed in keeps finished forecasts in their own database on the device, and someone who may only look has the Overview and the Forecast page", async ({ browser }) => {
  const c = reference(CASE);
  const overview = (page: Page) => page.getByRole("region", { name: "Net worth over time" }).getByRole("status");
  const worth = (page: Page) => page.getByRole("region", { name: "Net worth", exact: true });
  const anna = await signIn(browser, unique("Anna"));
  await importCase(anna, c);
  await synced(anna);
  const own = await anna.evaluate(() => `pefi-${JSON.parse(localStorage.getItem("pefi.user")!).id}`);
  expect(own).not.toBe("pefi-local");

  // The Overview's forecast is worked out here, and kept in Anna's database and nowhere else.
  await places(anna).getByRole("link", { name: "Overview" }).click();
  await expect(overview(anna)).toContainText(has(`Forecast to ${shortDate("2028-05-09")} · ${num(10000)} futures in `));
  await expect(overview(anna)).not.toContainText("kept from");
  await expect.poll(async () => Object.keys(await kept(anna))).toEqual([own]);
  // So it is there at once the next time, without the network.
  await anna.evaluate(async () => void (await navigator.serviceWorker.ready));
  await anna.context().setOffline(true);
  await anna.reload();
  await expect(overview(anna)).toContainText("kept from");
  await anna.context().setOffline(false);
  // The Forecast page keeps its own there too.
  await anna.goto("/future/forecast?group=total&duration=2y&samples=200&interval=*-*-01");
  await finished(anna, 200);
  const before = (await kept(anna))[own]!;
  await type(anna, "Samples", "300");
  await finished(anna, 300);
  await expect.poll(async () => (await kept(anna))[own]).toBeGreaterThan(before);

  // Bert may only look. His device is set to the same day, and works out its own forecasts.
  await anna.goto("/more/sharing");
  await anna.getByLabel("Name of the economy").fill("Home");
  await anna.getByLabel("Name of the economy").blur();
  await anna.getByLabel("Access for the invited").selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link").inputValue();
  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await bert.clock.install({ time: new Date(`${c.today}T12:00:00`) });
  await bert.goto("/");
  await expect(worth(bert)).toContainText(has(`Net worth${amount(c.expect["dashboard"].net_worth.total)}`));
  await expect(overview(bert)).toContainText(has(`Forecast to ${shortDate("2028-05-09")} · ${num(10000)} futures in `));
  const his = await bert.evaluate(() => `pefi-${JSON.parse(localStorage.getItem("pefi.user")!).id}`);
  expect(his).not.toBe(own);
  await expect.poll(async () => Object.keys(await kept(bert))).toEqual([his]);

  // The Forecast page is his to use: its parameters and its view of the Events are in the address, and store nothing.
  await places(bert).getByRole("link", { name: "Future" }).click();
  await bert.getByRole("link", { name: /^Forecast/ }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Forecast" })).toBeVisible();
  await bert.goto("/future/forecast?group=total&duration=2y&samples=200&interval=*-*-01");
  await finished(bert, 200);
  await type(bert, "Samples", "300");
  await expect.poll(() => asked(bert, "samples")).toBe("300");
  await finished(bert, 300);
  await events(bert).getByLabel("Nytt jobb", { exact: true }).selectOption("in");
  const both = bert.getByRole("region", { name: "With Nytt jobb, and as planned" });
  await expect(both.getByRole("status")).toContainText(has("300 futures in "));
  await expect(both.locator("dl")).toContainText("The difference");
  await synced(bert);
  // And Anna's plans are as they were: Nytt jobb still isn't planned.
  await anna.goto("/future/forecast?samples=200");
  await expect(events(anna).getByLabel("Nytt jobb", { exact: true })).toHaveValue("stored");
});
