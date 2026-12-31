// One of pefigo's reference cases for a browser test: its export, what pefigo
// was given and what it answered. The cases are made up.
import { readFileSync, readdirSync } from "node:fs";
import { expect, type Page } from "@playwright/test";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Case {
  name: string;
  /** The day pefigo answered on. */
  today: string;
  export: { tables: Record<string, any[]> };
  given: { rates: { from: string; to: string; rate?: number }[]; transfer_amounts?: Record<string, number> };
  expect: Record<string, any>;
}

/** The case of this name, such as generated/73. A test that reads a few answers may say which, as its own type. */
export function reference<C extends Pick<Case, "name"> = Case>(name: string): C {
  const folder = new URL("../testdata/reference/cases/", import.meta.url);
  for (const file of readdirSync(folder).sort()) {
    for (const line of readFileSync(new URL(file, folder), "utf8").split("\n")) {
      const found = line === "" ? undefined : (JSON.parse(line) as C);
      if (found?.name === name) return found;
    }
  }
  throw new Error(`no reference case ${name}`);
}

/** The account's name in the case's export. */
export const accountName = (c: Case, id: string): string => c.export.tables["account"]!.find((a) => a.id === id)!.name;

/** Stands in for the rate server, with the rates the case was given. */
async function rates(page: Page, c: Case): Promise<void> {
  await page.route("https://api.frankfurter.dev/**", (route) => {
    const url = new URL(route.request().url());
    const [base, to] = [url.searchParams.get("base")!, url.searchParams.get("symbols")!];
    const rate = c.given.rates.find((r) => r.from === base && r.to === to)?.rate;
    const headers = { "access-control-allow-origin": "*" };
    if (rate === undefined) return route.fulfill({ status: 404, contentType: "application/json", headers, body: '{"message":"not found"}' });
    return route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ amount: 1, base, date: c.today, rates: { [to]: rate } }) });
  });
}

/** Imports the case's export on a device whose clock says the day pefigo answered on, and fetches the rates it was given. */
export async function importCase(page: Page, c: Case): Promise<void> {
  await page.clock.install({ time: new Date(`${c.today}T12:00:00`) });
  await rates(page, c);
  await page.goto("/");
  await page.getByRole("link", { name: "Import from pefigo" }).click();
  await page.getByLabel("Export of pefigo").setInputFiles({ name: "pefigo-export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(c.export)) });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Everything in the file is here")).toBeVisible();
  if (c.given.rates.length === 0) return;
  await page.goto("/more/currency");
  for (const { from, rate } of c.given.rates) {
    await expect.poll(async () => (await page.getByLabel(`1 ${from} costs`, { exact: true }).inputValue()).replace(",", ".")).toBe(String(rate));
  }
}

/** Figures are grouped with spaces that don't break, which nobody types in a test. */
export const has = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s/g, "\\s"));
/** The same for a text that is all there is. */
export const exactly = (text: string) => new RegExp(`^${has(text).source}$`);
