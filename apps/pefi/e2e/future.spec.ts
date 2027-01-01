import { expect, test, type Page } from "@playwright/test";
import { household } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { moment } from "./future.made.ts";
import { places, sizes, startEmpty } from "./helpers.ts";
import { has, openCase, reference } from "./reference.ts";

const ahead = (page: Page) => page.getByRole("group", { name: "Ahead" }).getByRole("listitem");
const earlier = (page: Page) => page.getByRole("group", { name: "Before today" }).getByRole("listitem");
const ways = (page: Page) => page.getByRole("navigation", { name: "Future" });

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the Future shows the Events and Special Dates of a reference case in the order of their days", async ({ page }) => {
      // Three planned Events, two that aren't, and a Special Date. It is 1 January 2026.
      const c = reference("generated/73");
      await openCase(page, c);
      await places(page).getByRole("link", { name: "Future" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Future" })).toBeVisible();

      // From today on, soonest first, each with its date, whether it is planned, and what is in it.
      await expect(ahead(page)).toHaveCount(5);
      await expect(ahead(page)).toContainText([
        has("ExitPlanned17 Apr 2026, in 3 monthsAdds 1 account and 1 end of a transfer"),
        has("BarnUnplanned30 Nov 2026, in 10 monthsAdds 1 growth model, 1 salary amount, 1 bill, 1 bill amount and 1 share change"),
        has("Dag 125 Sep 2027, in 1 year 8 monthsSpecial Date"),
        has("BilköpUnplanned13 Dec 2027, in 1 year 11 monthsAdds 1 end of a transfer, 1 end of a bill and 1 investment round"),
        has("Nytt jobbPlanned14 Feb 2028, in 2 years 1 monthAdds 1 transfer, 2 salary amounts and 1 bill amount"),
      ]);
      // Under the year each is in.
      await expect(page.getByRole("group", { name: "Ahead" }).getByRole("heading")).toHaveText(["2026", "2027", "2028"]);
      await expect(page.getByRole("group", { name: "Ahead" }).getByRole("region", { name: "2027" }).getByRole("listitem")).toHaveCount(2);
      // What was is after it, latest first.
      await expect(earlier(page)).toHaveCount(1);
      await expect(earlier(page)).toContainText([has("FlyttPlanned28 Oct 2025, 2 months agoAdds 1 account, 2 bills and 1 end of a bill")]);
      // Every Event pefigo lists is there, planned or not.
      for (const event of [...c.expect.baseline.events, ...c.expect.baseline.left_out_events]) await expect(moment(page, event.name)).toHaveCount(1);
      for (const event of c.expect.baseline.left_out_events) await expect(moment(page, event.name)).toContainText("Unplanned");

      // The ways on: the Forecast, and the Special Dates, which come back here.
      await expect(ways(page).getByRole("link", { name: /^Forecast/ })).toHaveAttribute("href", "/future/forecast");
      await expect(ways(page).getByRole("link", { name: /^Special Dates/ })).toContainText(has("1 date. The overview’s forecast runs until Dag 1, 25 Sep 2027."));
      await ways(page).getByRole("link", { name: /^Special Dates/ }).click();
      await expect(page).toHaveURL(/\/future\/special-dates$/);
      await expect(page.getByRole("heading", { level: 1, name: "Special Dates" })).toBeVisible();
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/future$/);
      // A Special Date in the time line leads to them, and an Event to its page.
      await moment(page, "Dag 1").click();
      await expect(page).toHaveURL(/\/future\/special-dates$/);
      await page.goBack();
      await moment(page, "Bilköp").click();
      await expect(page.getByRole("heading", { level: 1, name: "Bilköp" })).toBeVisible();
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/future$/);
    });
  });
}

test("the address above an Event’s page leads to Future, where the Events are", async ({ page }) => {
  await startEmpty(page);
  await page.goto("/future/events");
  await expect(page).toHaveURL(/\/future$/);
  await expect(page.getByRole("heading", { level: 1, name: "Future" })).toBeVisible();
  await expect(page.getByText("This page doesn’t exist.")).toHaveCount(0);
});

test("the Future of an economy without Events says what one is, and the first is made from there", async ({ page }) => {
  await startEmpty(page);
  await places(page).getByRole("link", { name: "Future" }).click();
  await expect(page.getByText(/^Nothing is ahead yet\. An Event groups what changes around one date/)).toBeVisible();
  await expect(ways(page).getByRole("link", { name: /^Special Dates/ })).toContainText("None yet. Without one, the overview has no forecast.");
  await page.getByRole("link", { name: "Add an Event" }).last().click();
  await expect(page).toHaveURL(/\/future\/events\/new$/);
  const sheet = page.getByRole("dialog", { name: "New Event" });
  await sheet.getByLabel("Name").fill("Move to the coast");
  await sheet.getByLabel("Date", { exact: true }).fill("2040-06-01");
  await sheet.getByRole("button", { name: "Add the Event" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Move to the coast" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(ahead(page)).toContainText([has("Move to the coastPlanned1 Jun 2040, in ")]);
  await expect(ahead(page)).toContainText(["Adds nothing yet"]);
  // Closing the sheet without adding leaves nothing.
  await page.getByRole("link", { name: "Add an Event" }).first().click();
  await page.getByRole("dialog", { name: "New Event" }).getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/future$/);
  await expect(ahead(page)).toHaveCount(1);
});

test("the Future works without the server", async ({ page, context }) => {
  await openMade(page, household());
  await page.goto("/future");
  await expect(moment(page, "Event event-apartment")).toBeVisible();
  await context.setOffline(true);
  await moment(page, "Event event-apartment").click();
  await expect(page.getByRole("heading", { level: 1, name: "Event event-apartment" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Apartment");
  await page.getByLabel("Name", { exact: true }).blur();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(moment(page, "Apartment")).toContainText(has("Adds 1 account and 1 transfer"));
});
