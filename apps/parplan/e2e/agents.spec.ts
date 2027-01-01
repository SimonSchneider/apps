import { createHash, randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { addPeriod, newPlan, signIn, synced, unique } from "./helpers.ts";

test.skip(!process.env["E2E_RUNTIME"], "only the TypeScript server has tools for agents");

const redirect = "http://localhost:3118/callback";

/** Connects a program the way that Claude does it, and returns what calls its tools. */
async function connect(page: Page, name: string) {
  const { client_id } = await (await page.request.post("/auth/agents/register", { data: { client_name: "Claude", redirect_uris: ["http://localhost/callback"] } })).json();
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirect, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
  // The program would be listening there.
  await page.route(`${redirect}?*`, (route) => route.fulfill({ body: "Back in the program" }));
  await page.goto(`/connect?${query}`);
  await expect(page.getByText(`Claude vill använda Parplan som ${name}`)).toBeVisible();
  await page.getByRole("button", { name: "Tillåt", exact: true }).click();
  await expect(page.getByText("Back in the program")).toBeVisible();
  const code = new URL(page.url()).searchParams.get("code")!;
  const form = { grant_type: "authorization_code", code, client_id, redirect_uri: redirect, code_verifier: verifier };
  const { access_token } = await (await page.request.post("/auth/agents/token", { form })).json();
  return async (tool: string, args: object = {}) => {
    const res = await page.request.post("/mcp", { headers: { Authorization: `Bearer ${access_token}` }, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } } });
    const { result } = await res.json();
    const text = result.content[0].text as string;
    return result.isError ? text : JSON.parse(text);
  };
}

const number = (text: string) => Number(text.replace("−", "-").replace(/[^\d-]/g, ""));

/** The numbers of a screen's tiles, by what they're called. */
async function tiles(page: Page): Promise<number[]> {
  await expect(page.locator(".tiles strong").first()).toBeVisible();
  return (await page.locator(".tiles strong").allTextContents()).map(number);
}

/** Checks that what an agent is told is what the screens say. */
async function expectSame(page: Page, path: string, told: any): Promise<void> {
  await page.goto(path);
  await expect.poll(() => tiles(page)).toEqual([told.parents[0].daysPlanned, told.parents[1].daysPlanned, told.daysLeft]);
  const titles = await page.locator(".issues li:not(.good) strong").evaluateAll((all) => all.map((e) => e.lastChild!.textContent));
  expect(titles).toEqual(told.warnings.map((w: { title: string }) => w.title));
  await page.goto(`${path}/money`);
  const lost = told.parents[0].lessIncomeInAll + told.parents[1].lessIncomeInAll;
  const [average, usual, difference] = await tiles(page);
  expect([average, usual]).toEqual([told.household.averageIncomeInMonthsWithLeave, told.household.usualIncome]);
  expect(Math.abs(difference! + lost)).toBeLessThanOrEqual(1); // rounded before or after adding up
  const months = await page.locator(".months-money > li strong").evaluateAll((all) => all.map((e) => e.firstChild!.textContent!));
  expect(months).toHaveLength(told.months.length);
  for (const [i, text] of months.entries()) expect(Math.abs(number(text) - told.months[i].parents[0].income - told.months[i].parents[1].income)).toBeLessThanOrEqual(1);
}

test("an assistant gets the same numbers as the screens, and can try things without saving", async ({ browser }) => {
  test.slow();
  const name = unique("Kim");
  const phone = await signIn(browser, name);
  const path = await newPlan(phone, { birthDate: "2027-01-04" });
  await addPeriod(phone, "Kim", "2027-01-04", "2027-08-31", 6);
  await addPeriod(phone, "Robin", "2027-09-01", "2028-03-31", 3);
  await phone.goto("/account");
  await synced(phone);
  const use = await connect(await phone.context().newPage(), name);

  const { plans } = await use("list_plans");
  expect(plans).toMatchObject([{ parents: ["Kim", "Robin"], children: ["Ada"], canEdit: true }]);
  const before = await use("get_plan", { plan: plans[0].id });
  expect(before.periods).toHaveLength(2);
  expect(before.warnings.length).toBeGreaterThan(0);
  await expectSame(phone, path, before);

  const change = { plan: before.id, period: before.periods[1].id, daysPerWeek: 5, end: "2028-05-31" };
  const tried = await use("set_period", { ...change, try: true });
  expect(tried.daysLeft).toBeLessThan(before.daysLeft);
  expect(await use("get_plan", { plan: before.id })).toEqual(before);

  await phone.goto(path);
  await use("set_period", change);
  await expect.poll(async () => (await tiles(phone))[2]).toBe(tried.daysLeft); // without doing anything there
  expect(await use("get_plan", { plan: before.id })).toEqual(tried);
  await expectSame(phone, path, tried);

  expect(await use("set_period", { ...change, end: "2020-01-01" })).toBe("Sista dagen är före den första.");
  const fewer = await use("remove_period", { plan: before.id, period: before.periods[1].id });
  await expectSame(phone, path, fewer);
});

test("an assistant can be removed", async ({ browser }) => {
  const name = unique("Robin");
  const phone = await signIn(browser, name);
  const other = await phone.context().newPage();
  const use = await connect(other, name);
  expect(await use("list_plans")).toEqual({ plans: [] });
  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI-assistenter" }).click();
  await phone.getByRole("button", { name: "Ta bort Claude" }).click();
  await phone.getByRole("button", { name: "Ta bort", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Ta bort Claude" })).toBeHidden();
  await expect(use("list_plans")).rejects.toThrow();
});
