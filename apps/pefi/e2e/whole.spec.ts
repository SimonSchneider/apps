// The whole app as its owner meets it: start, import an export of pefigo that
// has every kind of entry, and then go everywhere the app links to. Every
// screen is reached by a link of another one, never by its address, and has
// to be whole: nothing that failed, nothing that a calculation left unsaid,
// and a way back to where it was opened from.
import { expect, test, type Page } from "@playwright/test";
import { sizes } from "./helpers.ts";
import { type Case, reference } from "./reference.ts";

/**
 * 13 accounts, one of them Startup Shares with rounds, a share change and an
 * option, 22 transfers, 2 Salaries, 3 Bill accounts with 10 Bills, 3 Events of
 * which one isn't planned, 2 Special Dates, and Bills in three other
 * currencies. It is 28 February 2026.
 */
const CASE = "generated/78";

/** The case with one Salary made gross, taxed in a made-up kommun, and forecasts of few samples so that each is there at once. */
function household(): Case {
  const c = reference(CASE);
  const tables = c.export.tables;
  tables["app_setting"]!.push({ key: "forecast_samples", value: "200" });
  Object.assign(tables["salary"]!.find((salary) => salary.enabled)!, { is_gross: true, kommun: "NORDVIK", forsamling: "NORDVIKS" });
  return c;
}

/** Stands in for the rate server and for Skatteverket, which has one kommun whose table takes 30 % of everything. */
async function world(page: Page, c: Case): Promise<void> {
  const headers = { "access-control-allow-origin": "*" };
  await page.route("https://api.frankfurter.dev/**", (route) => {
    const url = new URL(route.request().url());
    const [base, to] = [url.searchParams.get("base")!, url.searchParams.get("symbols")!];
    const rate = c.given.rates.find((r) => r.from === base && r.to === to)?.rate;
    if (rate === undefined) return route.fulfill({ status: 404, contentType: "application/json", headers, body: '{"message":"not found"}' });
    return route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ amount: 1, base, date: c.today, rates: { [to]: rate } }) });
  });
  const rates = [{ kommun: "NORDVIK", församling: "NORDVIKS", "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" }];
  const tax = [32, 33].map((n) => ({ tabellnr: `${n}`, "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": `${n - 2}`, "kolumn 5": `${n + 2}` }));
  await page.route("https://skatteverket.entryscape.net/**", (route) => {
    const url = new URL(route.request().url());
    const where = [...url.searchParams].filter(([name]) => !name.startsWith("_"));
    // A row without a year is the same every year.
    const all: Record<string, string>[] = (where.some(([name]) => name === "tabellnr") ? tax : rates).filter((row: Record<string, string>) => where.every(([name, value]) => row[name] === undefined || row[name] === value));
    return route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ results: all, resultCount: all.length }) });
  });
}

/** Where the page is, as a link to it says it. */
const address = (page: Page): string => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};

/** What went wrong while the screens were looked at, each with the screen it happened on. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  const own = (url: string) => new URL(url).origin === new URL(page.url()).origin;
  // Without an account, asking who is signed in is answered with 401, which the browser logs as an error.
  const expected = (url: string, status?: number) => new URL(url).pathname === "/api/me" && (status === undefined || status === 401);
  page.on("console", (message) => {
    if (message.type() === "error" && !expected(message.location().url || "http://none/")) problems.push(`${address(page)}: the console has the error ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`${address(page)}: ${error.message}`));
  page.on("requestfailed", (request) => {
    if (own(request.url())) problems.push(`${address(page)}: the request for ${new URL(request.url()).pathname} failed: ${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (own(response.url()) && response.status() >= 400 && !expected(response.url(), response.status())) problems.push(`${address(page)}: ${new URL(response.url()).pathname} answered ${response.status()}`);
  });
  return problems;
}

/** What no screen may say: a value that a calculation or a template left out, and the screen for an address that leads nowhere. */
const UNSAID = /undefined|NaN|\[object|Not here/;

/** A link of the app that the screen shows. Back is none: it leads to where the screen was opened from, whatever its address says. */
const LINK = "a[href^='/']:not(.back):visible";

/** Where the screen's links lead. With a sheet open, those of the sheet, as nothing behind it can be reached. */
async function links(page: Page, sheets: number): Promise<string[]> {
  const within = sheets > 0 ? page.getByRole("dialog") : page.locator("body");
  const found = await within.locator(LINK).evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  return [...new Set(found)];
}

/**
 * Looks at the screen that is open, then follows each of its links that
 * wasn't followed before, looks at where it leads in the same way, and comes
 * back: with the screen's own Back, or by closing its sheet, which have to
 * lead to where it was opened from. A place of the app has neither, and is
 * left by a link or by the browser.
 */
async function walk(page: Page, followed: Set<string>, problems: string[]): Promise<void> {
  const here = address(page);
  // An address that ends in new is a sheet over its list.
  const sheets = /\/new(\?|$)/.test(here) ? 1 : 0;
  await expect(page.getByRole("dialog")).toHaveCount(sheets);
  await expect(page.locator("h1")).toBeVisible();
  const text = await page.locator("body").innerText();
  const unsaid = UNSAID.exec(text);
  if (unsaid) problems.push(`${here}: the screen says “${text.slice(Math.max(0, unsaid.index - 60), unsaid.index + 40).replace(/\s+/g, " ")}”`);
  for (const href of await links(page, sheets)) {
    if (followed.has(href)) continue;
    followed.add(href);
    await (sheets > 0 ? page.getByRole("dialog") : page).locator(LINK).and(page.locator(`[href="${href}"]`)).first().click();
    await expect.poll(() => address(page), { message: `the link to ${href} on ${here}` }).toBe(href);
    await walk(page, followed, problems);
    // And back.
    const back = page.getByRole("link", { name: "Back", exact: true });
    const close = page.getByRole("dialog").getByRole("button", { name: "Close" });
    const returns = (await close.count()) > 0 ? close : (await back.count()) > 0 ? back : undefined;
    if (returns) {
      await returns.click();
      const came = await expect
        .poll(() => address(page), { timeout: 2000 })
        .toBe(here)
        .then(() => true, () => false);
      if (!came) problems.push(`${href}: Back leads to ${address(page)}, and it was opened from ${here}`);
    }
    if (address(page) !== here) {
      const way = page.locator(LINK).and(page.locator(`[href="${here}"]`)).first();
      if ((await way.count()) > 0) await way.click();
      else await page.goBack();
      await expect.poll(() => address(page), { message: `from ${href} back to ${here}` }).toBe(here);
    }
    await expect(page.getByRole("dialog")).toHaveCount(sheets);
  }
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("after an import, every screen is reached by a link, is whole, and leads back to where it was opened from", async ({ page }) => {
      test.slow();
      const c = household();
      await page.clock.install({ time: new Date(`${c.today}T12:00:00`) });
      await world(page, c);
      // The one address that is typed: where the app starts.
      await page.goto("/");
      const problems = watch(page);
      await page.getByRole("link", { name: "Import from pefigo" }).click();
      await page.getByLabel("Export of pefigo").setInputFiles({ name: "pefigo-export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(c.export)) });
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await expect(page.getByText("Everything in the file is here")).toBeVisible();
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Overview" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

      const followed = new Set(["/"]);
      await walk(page, followed, problems);

      // It went to every place, every list, a page of every kind, and every settings screen.
      const kinds = [
        "/balances",
        "/balances/table",
        "/balances/accounts",
        "/balances/accounts/:id",
        "/balances/accounts/new",
        "/money",
        "/money/transfers",
        "/money/transfers/:id",
        "/money/transfers/new",
        "/money/salaries",
        "/money/salaries/:id",
        "/money/salaries/new",
        "/money/bills",
        "/money/bills/:id",
        "/money/bills/new",
        "/money/bills/item/:id",
        "/money/bills/item/new",
        "/money/budget",
        "/money/payday",
        "/money/cashflows",
        "/future",
        "/future/events/:id",
        "/future/events/new",
        "/future/special-dates",
        "/future/forecast",
        "/more",
        "/more/sharing",
        "/more/economies",
        "/more/import",
        "/more/account-types",
        "/more/categories",
        "/more/special-dates",
        "/more/yearly-parameters",
        "/more/currency",
        "/more/forecast",
        "/more/export",
        "/account",
      ];
      const paths = [...followed].map((href) => href.replace(/\?.*$/, ""));
      const reached = new Set(paths.map((path) => (kinds.includes(path) ? path : path.replace(/\/[^/]+$/, "/:id"))));
      expect(kinds.filter((kind) => !reached.has(kind))).toEqual([]);
      // The forecast with an Event that isn't planned, next to the plans as they are.
      expect([...followed].some((href) => href.startsWith("/future/forecast?with="))).toBe(true);
      // The Startup Share account's page is among the accounts'.
      expect(paths.filter((path) => path.startsWith("/balances/accounts/")).length).toBeGreaterThan(c.export.tables["account"]!.length);
      expect(problems).toEqual([]);
    });
  });
}
