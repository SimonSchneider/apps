import { expect, test } from "@playwright/test";
import { addPeriod, fillPlan, newPlan, reachesAccount, synced } from "./helpers.ts";

test("a plan is made, checked and changed without an account", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /plan/i }).first().click();
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-08-31");
  // The next one goes on where that ended, with the other parent.
  await page.getByRole("button", { name: "Lägg till", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Första dagen")).toHaveValue("2027-09-01");
  await expect(sheet.getByRole("radio", { name: "Robin" })).toBeChecked();
  await sheet.getByLabel("Sista dagen").fill("2027-08-01");
  await sheet.getByRole("button", { name: /^Lägg till/ }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Sista dagen är före den första.");
  await sheet.getByLabel("Sista dagen").fill("2028-02-29");
  await sheet.getByRole("button", { name: /^Lägg till/ }).click();
  // From January to August, and from September to February.
  await expect(page.locator(".tiles strong")).toHaveText(["240", "182", "58"]);
  await expect(page.getByText("Inget bryter mot reglerna")).toBeVisible();

  // Everything is on the device.
  await synced(page, 6);
  await page.context().setOffline(true);
  await page.goto("about:blank");
  await page.context().setOffline(false);
  await page.goto("/");
  await expect(page.locator(".tiles strong")).toHaveText(["240", "182", "58"]);

  await page.getByRole("button", { name: /^Robin med Ada/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ta bort" }).click();
  await expect(page.locator(".tiles strong")).toHaveText(["240", "0", "240"]);
  // Big enough for a finger.
  expect((await page.getByRole("button", { name: "Ångra" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole("button", { name: "Ångra" }).click();
  await expect(page.locator(".tiles strong")).toHaveText(["240", "182", "58"]);
});

test("it warns when a plan breaks the rules", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-06-30");
  await addPeriod(page, "Robin", "2027-02-01", "2027-05-31");
  await expect(page.getByRole("region", { name: "Kontroll mot reglerna" }).getByText(/60/).first()).toBeVisible();
  await expect(page.getByText("Inget bryter mot reglerna")).toBeHidden();
  // In words too, not only by the color of the triangle.
  await expect(page.getByRole("region", { name: "Kontroll mot reglerna" }).getByRole("listitem").filter({ hasText: "För många dubbeldagar" }).getByText("Går inte")).toBeVisible();
  await page.getByRole("link", { name: "Så räknar vi" }).click();
  await expect(page.getByRole("row", { name: /Mest per dag/ })).toContainText("1 267 kr");
});

test("a warning leads to its days in the calendar, which marks them", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-06-30");
  await addPeriod(page, "Robin", "2027-02-01", "2027-05-31"); // 60 days together until 1 April
  await addPeriod(page, "Robin", "2028-01-10", "2028-03-05", 4); // after the first birthday
  const rules = page.getByRole("region", { name: "Kontroll mot reglerna" });
  const day = (label: RegExp) => page.getByRole("button", { name: label });

  await rules.getByRole("listitem").filter({ hasText: "För många dubbeldagar" }).getByRole("link", { name: "Visa april 2027 i kalendern" }).click();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "April 2027" })).toBeInViewport();
  await expect(day(/ 2 april/)).toHaveAccessibleName(/Robin: ledig med Ada \(går inte: För många dubbeldagar\)/);
  await expect(day(/ 2 april/)).toHaveClass(/wrong/);
  await expect(day(/ 1 april/)).not.toHaveAccessibleName(/går inte/);

  // Another year than the calendar opens with.
  await page.goBack();
  await rules.getByRole("listitem").filter({ hasText: "Robin kan förlora sin SGI" }).getByRole("link", { name: "Visa januari 2028 i kalendern" }).click();
  await expect(page.getByRole("heading", { name: "2028", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Vecka 2 i januari, se upp: Robin kan förlora sin SGI" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Vecka 2 i januari" })).toHaveClass(/caution/);
  await page.getByRole("button", { name: "Förra året" }).click();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
});

test("a plan counts from what was used on a date", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-02-28");
  await addPeriod(page, "Kim", "2027-03-01", "2027-03-31");
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  await tab("Dagar").click();
  await page.getByRole("button", { name: "Ange nuläget" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Räkna från och med").fill("2027-03-11");
  // It starts from what the plan says: 56 days until March, and 10 of March.
  await expect(sheet.getByLabel("Kim, sjukpenningnivå")).toHaveValue("66");
  await sheet.getByLabel("Kim, sjukpenningnivå").fill("400");
  await sheet.getByRole("button", { name: "Spara" }).click();
  await expect(sheet.getByRole("alert")).toContainText("från 0 till 300");
  await sheet.getByLabel("Kim, sjukpenningnivå").fill("70");
  await sheet.getByLabel("Robin, sjukpenningnivå").fill("12");
  await sheet.getByLabel("Robin, sjukpenningnivå").press("Enter");
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Nuläge" }).getByRole("row", { name: /^Sjukpenningnivå/ })).toContainText(/70.*12/);

  // An employer's top-up has months of its own.
  await tab("Familj").click();
  await page.getByRole("region", { name: "Kim", exact: true }).getByRole("button", { name: "Lägg till" }).click();
  await tab("Dagar").click();
  await page.getByRole("button", { name: "Ändra" }).click();
  await expect(sheet.getByLabel("Kim, föräldralön 10 %")).toHaveValue("2"); // January and February
  await sheet.getByLabel("Kim, föräldralön 10 %").fill("6");
  await sheet.getByRole("button", { name: "Spara" }).click();
  await expect(page.getByRole("region", { name: "Nuläge" }).getByRole("row", { name: /^Föräldralön/ })).toContainText("6");
  await tab("Inkomst").click();
  await page.getByRole("button", { name: /^mar/ }).click();
  await expect(page.getByRole("row", { name: /^Dagar med/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /^Föräldralön/ })).toBeHidden(); // all six are used

  // 21 days of March are left to count.
  await tab("Plan").click();
  await expect(page.locator(".tiles strong")).toHaveText(["21", "0", `${480 - 70 - 12 - 21}`]);
  await expect(page.getByRole("button", { name: /^Kim med Ada/ })).toHaveCount(1);
  await page.getByText(/^1 period före/).click();
  await expect(page.getByRole("button", { name: /^Kim med Ada/ })).toHaveCount(2);

  await tab("Dagar").click();
  await page.getByRole("button", { name: "Ändra" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ta bort" }).click();
  await tab("Plan").click();
  await expect(page.locator(".tiles strong")).toHaveText(["87", "0", "393"]);
});

test("the days per year show what they're for", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-01-04", "2027-08-31");
  await page.getByRole("navigation").getByRole("link", { name: "Dagar" }).click();
  // 480 - 240 in the plan - 96 that can be saved.
  const split = page.locator(".split dl > div");
  await expect(split).toHaveText([/^I planen240$/, /^Förslag före 4-årsdagen, januari 2031.*144$/, /^Förslag efter 4-årsdagen, till januari 2039.*96$/]);
  const year = (n: number) => page.locator(".years > li").filter({ hasText: new RegExp(`^${n}`) });
  await expect(year(2027)).toContainText("Ada, i planen: 240");
  await expect(year(2031)).toContainText("Ada fyller 4 i januari");
  await expect(year(2035)).toContainText("Ada, förslag efter 4 år: 12");

  // The plan can be fixed for longer, until there's no time for some days.
  await expect(year(2028)).toContainText("förslag");
  const until = page.getByLabel("Planen är klar till och med");
  await until.fill("2028-12-31");
  await until.press("Enter");
  await expect(page.getByText("Förslaget börjar 1 jan. 2029")).toBeVisible();
  await expect(year(2028)).toHaveCount(0);
  await until.fill("2031-01-31");
  await until.press("Enter");
  await expect(page.getByText("144 dagar för Ada hinner inte tas ut")).toBeVisible();
  await page.getByRole("button", { name: "Ta bort datumet" }).click();
  await expect(year(2028)).toContainText("förslag");
  await expect(page.getByText("hinner inte tas ut")).toBeHidden();
});

test("a goal is added with Enter from either field, and a mistake is said in words", async ({ page }) => {
  const plan = await newPlan(page);
  await page.goto(`${plan}/days`);
  const goals = page.locator("section").filter({ hasText: "Egna mål" });
  const sheet = page.getByRole("dialog");
  await goals.getByRole("button", { name: "Lägg till" }).click();
  await sheet.getByLabel("År").fill("1999");
  await sheet.getByLabel("År").press("Enter");
  await expect(sheet.getByRole("alert")).toHaveText("Ange ett år mellan 2000 och 2100.");
  await sheet.getByLabel("År").fill("2030");
  await expect(sheet.getByRole("alert")).toBeHidden();
  await sheet.getByLabel("Dagar").fill("");
  await sheet.getByRole("button", { name: "Lägg till" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Ange ett antal dagar från 1 till 480.");
  await sheet.getByLabel("Dagar").fill("30");
  await sheet.getByLabel("Dagar").press("Enter");
  await expect(sheet).toBeHidden();
  await expect(goals.getByText("2030: 30 dagar")).toBeVisible();

  await goals.getByRole("button", { name: "Lägg till" }).click();
  await sheet.getByLabel("År").fill("2031");
  await sheet.getByLabel("År").press("Enter");
  await expect(goals.getByText("2031: 20 dagar")).toBeVisible();
});

test("days change in the calendar by tapping, by week and by dragging", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-02-01", "2027-02-05", 5);
  await page.getByRole("link", { name: "Kalender" }).click();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  const day = (label: RegExp) => page.getByRole("button", { name: label });
  await expect(day(/ 1 februari/)).toHaveAccessibleName(/Kim: ledig med Ada/);
  await day(/ 1 februari/).tap(); // vacation, which takes over
  await expect(day(/ 1 februari/)).toHaveAccessibleName(/Kim: semester/);
  await page.getByRole("radio", { name: "Föräldraledig" }).check();
  await page.getByRole("button", { name: "Vecka 10 i mars" }).click();
  await expect(day(/ 8 mars/)).toHaveAccessibleName(/Kim: ledig med Ada/);
  await expect(page.getByRole("row", { name: /Dagar med föräldrapenning/ })).toContainText("11");
  // February is in the vacation year that began the April before, and the year has a part of the next one too.
  await expect(page.getByRole("row", { name: /Semesterdagar april 2026 – mars 2027/ }).getByRole("cell")).toHaveText(["1", "0"]);
  await expect(page.getByRole("row", { name: /Semesterdagar april 2027 – mars 2028/ }).getByRole("cell")).toHaveText(["0", "0"]);

  await page.getByRole("radio", { name: "Robin" }).check();
  await day(/ 5 april/).scrollIntoViewIfNeeded();
  await day(/ 5 april/).hover();
  await page.mouse.down();
  await day(/ 6 april/).hover();
  await day(/ 7 april/).hover();
  await page.mouse.up();
  for (const d of [/ 5 april/, / 6 april/, / 7 april/]) await expect(day(d)).toHaveAccessibleName(/Robin: ledig med Ada/);
  await expect(day(/ 8 april/)).not.toHaveAccessibleName(/Robin: ledig/);
  await page.getByRole("button", { name: "Återställ enstaka lediga dagar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Återställ" }).click();
  await expect(day(/ 5 april/)).not.toHaveAccessibleName(/Robin/);
  await expect(day(/ 1 februari/)).toHaveAccessibleName(/Kim: semester/);
  await page.getByRole("navigation").getByRole("link", { name: "Dagar" }).click();
  await expect(page.getByRole("table", { name: "Semester per år" }).getByRole("row", { name: /april 2026 – mars 2027/ })).toContainText(/1.*0/);
  // A single day is one date, not from it to itself.
  await page.getByRole("navigation").getByRole("link", { name: "Plan" }).click();
  await expect(page.getByRole("img", { name: /^Semester 1 feb\.? 2027, 1 dag$/ })).toBeVisible();
});

test("the tabs of a plan aren't steps to go back through", async ({ page }) => {
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  // The app opens on what's there: nothing yet.
  await page.goto("/");
  await page.getByRole("button", { name: "Skapa en plan" }).click();
  const plan = await fillPlan(page);
  await tab("Kalender").click();
  await tab("Inkomst").click();
  await expect(page).toHaveURL(`${plan}/money`);
  // The phone's way back leads out of the plan, to the plans and not to the plan once more.
  await page.goBack();
  await expect(page).toHaveURL("/plans");
  await expect(page.getByRole("heading", { name: "Planer" })).toBeVisible();

  // A tab that was opened by a link in another one is a step back to that one, also by its tab.
  await page.getByRole("link", { name: /Ledighet med Ada/ }).click();
  await tab("Familj").click();
  await page.getByRole("link", { name: "nuläge under Dagar" }).click();
  await expect(page).toHaveURL(`${plan}/days`);
  await tab("Familj").click();
  await expect(page).toHaveURL(`${plan}/family`);
  await page.goBack();
  await expect(page).toHaveURL("/plans");

  // The next time, the app opens on the plan, at the plan's own address.
  await page.goto("/");
  await expect(page).toHaveURL(plan);
  await expect(page.getByRole("heading", { name: "Ledighet med Ada" })).toBeVisible();
});

test("back leads to where a plan or a page of it was opened from, as far down as it was", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 500 });
  const plan = await newPlan(page);
  await addPeriod(page, "Kim", "2027-02-01", "2027-08-31");
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  const back = page.getByRole("link", { name: "Tillbaka" });
  // The app was opened on the plan, so back leads to what's above it.
  await back.click();
  await expect(page).toHaveURL("/plans");
  await page.getByRole("link", { name: /Ledighet med Ada/ }).click();
  await tab("Kalender").click();
  await tab("Inkomst").click();
  const rules = page.getByRole("link", { name: "Så räknar vi" });
  await rules.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => document.scrollingElement!.scrollTop);
  const before = await scrolled();
  expect(before).toBeGreaterThan(0);
  await rules.click();
  await expect(page.getByRole("heading", { name: "Så räknar vi" })).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(`${plan}/money`);
  await expect.poll(scrolled).toBe(before);
  // And from the plan to the plans, whatever tabs were looked at.
  await back.click();
  await expect(page).toHaveURL("/plans");
  await expect(page.getByRole("link", { name: /Ledighet med Ada/ })).toBeVisible();
});

test("a deleted plan is left by the way back, and no step leads into it again", async ({ page }) => {
  // The start leads on to the plans, and the form that makes a plan is replaced by the plan.
  await page.goto("/");
  await page.getByRole("button", { name: "Skapa en plan" }).click();
  const plan = await fillPlan(page);
  await page.getByRole("link", { name: "Ledighet med Ada: namn och personer" }).click();
  await expect(page).toHaveURL(`${plan}/sharing`);
  await page.getByRole("button", { name: "Ta bort planen" }).click();
  await page.getByRole("dialog", { name: "Ta bort Ledighet med Ada?" }).getByRole("button", { name: "Ta bort" }).click();
  // Out of the plan, to where the plans are: none is left.
  await expect(page).toHaveURL("/plans");
  await expect(page.getByRole("button", { name: "Skapa en plan" })).toBeVisible();
  // The phone's own way back led to the page of the plan that is gone.
  await page.goBack();
  await expect(page).toHaveURL("/plans");
  await expect(page.getByRole("button", { name: "Skapa en plan" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Finns inte här" })).toBeHidden();
});

test("the calendar is as it was left after a look at something else, and this year opens at this month", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-08-16T10:00:00"));
  const plan = await newPlan(page);
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  const month = (name: string) => page.getByRole("heading", { name, exact: true });
  await tab("Kalender").click();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  await expect(month("Augusti")).toBeInViewport();
  await expect(month("Januari")).not.toBeInViewport();

  await page.getByRole("button", { name: "Nästa år" }).click();
  await page.getByRole("radio", { name: "Robin" }).check();
  await page.getByRole("radio", { name: "Hemma obetalt" }).check();
  const asLeft = async () => {
    await expect(page.getByRole("heading", { name: "2028", exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Robin" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Hemma obetalt" })).toBeChecked();
  };
  await tab("Plan").click();
  await expect(page.getByRole("heading", { name: "Kontroll mot reglerna" })).toBeVisible();
  await tab("Kalender").click();
  await asLeft();
  // Another year than this one opens at its start.
  await expect(month("Januari")).toBeInViewport();
  await page.getByRole("link", { name: "Konto" }).click();
  await expect(page.getByRole("heading", { name: "Konto" })).toBeVisible();
  await page.getByRole("link", { name: "Tillbaka" }).click();
  await asLeft();
  await page.reload();
  await asLeft();

  // Coming back leads to where the calendar was left, not to this month again.
  await page.getByRole("button", { name: "Förra året" }).click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.getByRole("link", { name: "Konto" }).click();
  await expect(page.getByRole("heading", { name: "Konto" })).toBeVisible();
  await page.getByRole("link", { name: "Tillbaka" }).click();
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  await expect(month("Januari")).toBeInViewport();
  // The app opened on the calendar is at this month too.
  await page.goto(`${plan}/calendar`);
  await expect(page.getByRole("heading", { name: "2027", exact: true })).toBeVisible();
  await expect(month("Augusti")).toBeInViewport();
});

test("the calendar only says that days can be dragged over where there is a mouse", async ({ page, browser }) => {
  await newPlan(page);
  await page.getByRole("link", { name: "Kalender" }).click();
  await expect(page.getByText("Tryck på veckonumret för hela veckan.")).toBeVisible();
  await expect(page.getByText("Med mus kan du dra.")).toBeHidden();
  const desk = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false })).newPage();
  await newPlan(desk);
  await desk.getByRole("link", { name: "Kalender" }).click();
  await expect(desk.getByText("Med mus kan du dra.")).toBeVisible();
});

test("the calendar tells work from being at home on the days without föräldrapenning", async ({ page }) => {
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-02-01", "2027-02-14", 4);
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  const day = (label: RegExp) => page.getByRole("button", { name: label });
  await tab("Kalender").click();
  await expect(day(/ 5 februari/)).toHaveAccessibleName(/Kim: hemma obetalt/);
  await tab("Plan").click();
  await page.getByRole("button", { name: /^Kim med Ada.*Hemma obetalt övriga vardagar/ }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: "Hemma obetalt" })).toBeChecked();
  await page.getByRole("dialog").getByRole("radio", { name: "Jobbar" }).check();
  await page.getByRole("dialog").getByRole("button", { name: /^Spara/ }).click();
  await expect(page.getByRole("button", { name: /^Kim med Ada.*Jobbar övriga vardagar/ })).toBeVisible();
  await tab("Kalender").click();
  await expect(day(/ 5 februari/)).toHaveAccessibleName(/Kim: jobbar/);
  // One of the weeks is different.
  await page.getByRole("radio", { name: "Hemma obetalt" }).check();
  await page.getByRole("button", { name: "Vecka 6 i februari" }).click();
  await expect(day(/ 12 februari/)).toHaveAccessibleName(/Kim: hemma obetalt/);
  await expect(day(/ 11 februari/)).toHaveAccessibleName(/Kim: ledig med Ada/);
  await expect(day(/ 5 februari/)).toHaveAccessibleName(/Kim: jobbar/);
  await day(/ 12 februari/).tap();
  await expect(day(/ 12 februari/)).toHaveAccessibleName(/Kim: jobbar/);
});

test("income is after tax once both municipalities are known", async ({ page }) => {
  await page.context().route("https://skatteverket.entryscape.net/**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const year = query.get("år") ?? "";
    if (query.has("tabellnr")) {
      const results = Array.from({ length: 80 }, (_, i) => ({ år: year, "antal dgr": "30B", tabellnr: query.get("tabellnr"), "inkomst fr.o.m.": `${i * 1000 + 1}`, "inkomst t.o.m.": `${(i + 1) * 1000}`, "kolumn 1": `${i * 200}`, "kolumn 5": `${i * 260}` }));
      return route.fulfill({ json: { resultCount: 80, offset: 0, limit: 500, results } });
    }
    const results = [{ år: year, kommun: "LUND", församling: "LUNDS ÖSTRA STADSFÖRS.", "summa, inkl. kyrkoavgift": "33.50", "summa, exkl. kyrkoavgift": "32.42" }];
    return route.fulfill({ json: { resultCount: 1, offset: 0, limit: 500, results } });
  });
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  await newPlan(page);
  await addPeriod(page, "Kim", "2027-02-01", "2027-02-28");
  await tab("Inkomst").click();
  await expect(page.getByText("Beloppen är före skatt")).toBeVisible();
  // 28 days at 40 000 × 12 × 0.97 × 0.8 / 365 = 1 020, and Robin's salary.
  await page.getByRole("button", { name: /^feb/ }).click();
  await expect(page.getByRole("row", { name: /^Föräldrapenning/ }).first()).toContainText("28 560 kr");
  await tab("Familj").click();
  for (const who of ["Kim", "Robin"]) {
    const card = page.getByRole("region", { name: who, exact: true });
    await card.getByText(/^Skatt/).click();
    await card.getByLabel("Kommun").selectOption({ index: 1 });
    await expect(card.getByText(/Lönen efter skatt/)).toBeVisible();
  }
  await tab("Inkomst").click();
  await expect(page.getByText("Beloppen är före skatt")).toBeHidden();
  await page.getByRole("button", { name: /^feb/ }).click();
  // (28 560 → 28) × 260 and (35 000 → 34) × 200.
  await expect(page.getByRole("row", { name: /^Skatt/ })).toContainText(/7.280 kr.*6.800 kr/);
});

test("a link from the old planner can be opened", async ({ page }) => {
  const { default: lz } = await import("lz-string");
  const old = {
    children: [{ id: "a", name: "Ada", birthDate: "2027-01-04", usedDays: [{ sjuk: 0, lagsta: 0 }, { sjuk: 0, lagsta: 0 }] }],
    parents: [{ name: "Kim", salary: 40000, topups: [] }, { name: "Robin", salary: 35000, topups: [] }],
    rules: [{ id: "r", pi: 0, ci: "a", start: "2027-02-01", end: "2027-02-05", dpw: 5 }],
  };
  await page.goto(`/#${lz.compressToEncodedURIComponent(JSON.stringify(old))}`);
  await expect(page).toHaveURL(/\/plans\/[^/#]+$/);
  await expect(page.getByRole("button", { name: /^Kim med Ada/ })).toBeVisible();
});

test("a new version loads by itself, or is offered to someone who is busy", async ({ page }) => {
  await newPlan(page);
  await synced(page, 4);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  // The first visit gets its copy late. From now on, the app runs from it.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ledighet med Ada" })).toBeVisible();
  // Another address for the service worker is a new one for the browser, as after a deploy.
  const deploy = (version: string) => page.evaluate((v) => void navigator.serviceWorker.register(`/sw.js?${v}`), version);
  const mark = () => page.evaluate(() => void document.body.setAttribute("data-old", ""));
  const old = page.locator("body[data-old]");

  await mark();
  // Touching the page anywhere makes them busy. The plan's name is a link, so it's another heading.
  await page.getByRole("heading", { name: "Kontroll mot reglerna" }).click();
  await deploy("2");
  await page.getByRole("button", { name: "Uppdatera" }).click();
  await expect(old).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ledighet med Ada" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Uppdatera" })).toBeHidden();

  await mark();
  await deploy("3");
  await expect(old).toHaveCount(0);
});

test("every screen but a form leads to the account, and back", async ({ page }) => {
  const plan = await newPlan(page);
  // The start has no screen of its own: it leads to the plan or to the plans.
  const paths = ["/plans", "/rules", plan, ...["calendar", "days", "money", "family", "sharing"].map((tab) => `${plan}/${tab}`), "/nowhere"];
  await reachesAccount(page, paths, { account: "Konto", back: "Tillbaka", forms: ["/new"] });
});
