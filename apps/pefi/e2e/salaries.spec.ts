import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { amount, signedAmount } from "../web/src/ui/format.ts";
import { row, type Tables } from "../web/test/made.ts";
import { openMade } from "./balances.made.ts";
import { openFile, places, signIn, sizes, synced, unique, written } from "./helpers.ts";
import { reference } from "./reference.ts";

/** Figures are grouped with spaces that don't break, which nobody types in a test. */
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s");
const has = (text: string) => new RegExp(escaped(text));
/** These texts in this order, with anything between them. */
const inOrder = (...texts: string[]) => new RegExp(texts.map(escaped).join(".*"));

type Row = Record<string, string>;

/** Stands in for Skatteverket: its rows of tax rates and of tax tables, whether it can be reached, and what it was asked. */
interface Skatteverket {
  rates: Row[];
  tables: Row[];
  down: boolean;
  /** Answers wait for this, if it is there. */
  hold?: Promise<void>;
  asked: string[];
}

const RATES = "/c67b320b-ffee-4876-b073-dd9236cd2a99";

/** A row without a year is the same every year. */
async function skatteverket(page: Page, has: Partial<Skatteverket> = {}): Promise<Skatteverket> {
  const skv: Skatteverket = { rates: [], tables: [], down: false, asked: [], ...has };
  await page.route("https://skatteverket.entryscape.net/**", async (route) => {
    const url = new URL(route.request().url());
    const where = [...url.searchParams].filter(([name]) => !name.startsWith("_"));
    skv.asked.push(`${url.pathname.endsWith(RATES) ? "rates" : "tables"} ${where.map(([name, value]) => `${name}=${value}`).join(" ")}`);
    if (skv.down) return route.abort();
    await skv.hold;
    const all = (url.pathname.endsWith(RATES) ? skv.rates : skv.tables).filter((each) => where.every(([name, value]) => each[name] === undefined || each[name] === value));
    const from = Number(url.searchParams.get("_offset") ?? 0);
    const results = all.slice(from, from + Number(url.searchParams.get("_limit") ?? 500));
    return route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ results, resultCount: all.length }) });
  });
  return skv;
}

/** A made-up kommun: without the church's fee its rate is table 32, and with it table 33. */
const nordvik: Row[] = [
  { kommun: "NORDVIK", församling: "NORDVIKS", "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" },
  { kommun: "NORDVIK", församling: "SJÖBY", "summa, inkl. kyrkoavgift": "33.10", "summa, exkl. kyrkoavgift": "32.05" },
];
/** Made-up tables: table 32 takes 30 % of every salary and 34 % of föräldrapenning, and table 33 takes 31 % and 35 %. */
const flat: Row[] = [32, 33].map((n) => ({ tabellnr: `${n}`, "antal dgr": "30%", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "", "kolumn 1": `${n - 2}`, "kolumn 5": `${n + 2}` }));

interface Breakdown {
  gross_monthly: number;
  vacation_supplement: number;
  sick_pay_deduction: number;
  vab_deduction: number;
  adjusted_gross: number;
  tax: number;
  net_monthly: number;
  is_full_parental_leave: boolean;
  fk_sjuk_compensation: number;
  pension_contribution: number;
}

interface Case {
  name: string;
  today: string;
  export: { tables: Record<string, Record<string, unknown>[]> };
  expect: { salaries: { name: string; is_gross: boolean; current_amount: number; segments: { start_date: string; breakdown: Breakdown }[] | null; current_segment: number | null }[] };
}

/** What the made-up column 5 of table 31 takes of a month's föräldrapenning, whatever its size. */
const LEAVE_TAX = 5000;

/**
 * Skatteverket's table 31 of 2025 as the reference has it, in Skatteverket's
 * own columns. The reference has column 1 only, as pefigo reads no other. The
 * column 5 here is made up: the same amount on every income up to 80 000.
 */
function table31(): Row[] {
  const { rows } = JSON.parse(readFileSync(new URL("../testdata/reference/refdata/tax_table_31_2025.json", import.meta.url), "utf8")) as { rows: [number, number, number, number][] };
  return rows.map(([from, to, percent, tax]) => ({ år: "2025", tabellnr: "31", "antal dgr": percent ? "30%" : "30B", "inkomst fr.o.m.": `${from}`, "inkomst t.o.m.": to === 0 ? "" : `${to}`, "kolumn 1": `${tax}`, "kolumn 5": percent ? "40" : `${LEAVE_TAX}` }));
}

const salaries = (page: Page) => page.getByRole("list", { name: "Salaries" }).getByRole("listitem");
const month = (page: Page) => page.getByRole("region", { name: "This month" });
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const line = (within: Page | Locator, name: string) => within.getByRole("row", { name: new RegExp(`^${name}`) });

/** A household to add Salaries to: accounts to pay to, an Event, and the year's parameters. */
function home(): Tables {
  return {
    account: [row.account("acc-checking-01", { name: "Checking" }), row.account("acc-pension-002", { name: "Tjänstepension" })],
    event: [row.event("event-move-00001", 20878, { name: "Move" })],
    // An inkomstbasbelopp of 76 200 and a prisbasbelopp of 57 300, from 2025.
    swe_yearly_params: [row.yearly("yearly-2025-0123456789abcdef0123")],
  };
}

const GROSS = "salary-nordvik-0123456789abcdef0";

/** The same with a Gross Salary of 50 000 taxed in Nordvik, and a net one. */
function withSalaries(): Tables {
  return {
    ...home(),
    salary: [
      row.salary(GROSS, { name: "Nordvik AB", is_gross: true, kommun: "NORDVIK", forsamling: "NORDVIKS", to_account_id: "acc-checking-01", pension_account_id: "acc-pension-002" }),
      row.salary("salary-sidejob-0123456789abcdef0", { name: "Sidejob" }),
    ],
    salary_amount: [row.salaryAmount("amount-nordvik-0123456789abcdef0", GROSS, { amount: "fixed(50000)" }), row.salaryAmount("amount-sidejob-0123456789abcdef0", "salary-sidejob-0123456789abcdef0", { amount: "fixed(12000)" })],
    salary_adjustment: [row.salaryAdjustment("adjust-nordvik-0123456789abcdef0", GROSS)],
  };
}

for (const [size, device] of Object.entries(sizes)) {
  test.describe(`in a ${size} window`, () => {
    test.use(device);

    test("the salaries of a reference case pay what pefigo said", async ({ page }) => {
      // Four Salaries. The gross one is taxed in Stockholm as a member of the church: table 31, and Skatteverket had none for 2026.
      const c = reference<Case>("generated/75");
      await page.clock.install({ time: new Date(`${c.today}T12:00:00`) });
      const skv = await skatteverket(page, {
        rates: [{ år: "2025", kommun: "STOCKHOLM", församling: "BROMMA FÖRSAMLING", "summa, inkl. kyrkoavgift": "31.38", "summa, exkl. kyrkoavgift": "30.38" }],
        tables: table31(),
      });
      await page.goto("/");
      await openFile(page, c.export);

      await page.goto("/money/salaries");
      await expect(page.getByRole("heading", { level: 1, name: "Salaries" })).toBeVisible();
      expect(c.expect.salaries.map((s) => s.name)).toEqual(["Extrajobb", "Konsultarvode", "Lön A", "Lön B"]);
      await expect(salaries(page)).toHaveText(c.expect.salaries.map((s) => new RegExp(`^${s.name}`)));
      for (const [i, salary] of c.expect.salaries.entries()) {
        if (!salary.is_gross) await expect(salaries(page).nth(i)).toContainText(has(amount(salary.current_amount)));
      }
      const gross = c.expect.salaries[1]!;
      const now = gross.segments![gross.current_segment!]!.breakdown;
      expect([now.gross_monthly, now.tax, now.net_monthly, now.pension_contribution]).toEqual([46000, 10163, 35837, 2070]);
      for (const figure of [now.net_monthly, now.gross_monthly, now.tax, now.pension_contribution]) await expect(salaries(page).nth(1)).toContainText(has(amount(figure)));
      // It asked for the rate of the year, then of the year before, and for that one's table.
      expect([...new Set(skv.asked.filter((each) => each.includes("kommun=") || each.startsWith("tables")))].sort()).toEqual([
        "rates kommun=STOCKHOLM församling=BROMMA FÖRSAMLING år=2025",
        "rates kommun=STOCKHOLM församling=BROMMA FÖRSAMLING år=2026",
        "tables tabellnr=31 år=2025 antal dgr=30%",
        "tables tabellnr=31 år=2025 antal dgr=30B",
      ]);

      await salaries(page).nth(1).getByRole("link").click();
      await expect(page.getByRole("heading", { level: 1, name: "Konsultarvode" })).toBeVisible();
      await expect(month(page)).toContainText(has(amount(now.net_monthly)));
      const statement = page.getByRole("table", { name: "How June 2026 comes about" });
      await expect(statement.getByRole("row")).toHaveText([has(`Gross salary${amount(46000)}`), /^Tax/, has(`Net${amount(35837)}`), /^Pension \(ITP1\)/]);
      await expect(line(statement, "Tax")).toContainText(has(signedAmount(-10163)));
      await expect(line(statement, "Tax")).toContainText("Table 31 of 2025, column 1. Skatteverket has none for 2026 yet.");
      await expect(line(statement, "Pension")).toContainText(has(amount(2070)));

      // Its time line: every segment pefigo has, with the net of each. A month of full parental leave is taxed here, which it isn't in pefigo.
      const stretches = page.getByRole("list", { name: "Time line" }).getByRole("listitem");
      await expect(stretches).toHaveCount(gross.segments!.length);
      const netOf = (b: Breakdown) => (b.is_full_parental_leave ? b.fk_sjuk_compensation - LEAVE_TAX : b.net_monthly);
      for (const [i, segment] of gross.segments!.entries()) await expect(stretches.nth(i)).toContainText(has(amount(netOf(segment.breakdown))));
      await expect(stretches.nth(gross.current_segment!)).toContainText("Applies today");

      // A month with vacation, sick leave and VAB.
      const away = gross.segments!.findIndex((s) => s.breakdown.vab_deduction !== 0 && !s.breakdown.is_full_parental_leave);
      const b = gross.segments![away]!.breakdown;
      await stretches.nth(away).getByRole("button").first().click();
      const adjusted = stretches.nth(away).getByRole("table");
      await expect(adjusted.getByRole("row")).toHaveText([/^Gross salary/, /^Semestertillägg/, /^Sick leave/, /^VAB/, /^Before tax/, /^Tax/, /^Net/, /^Pension/]);
      await expect(line(adjusted, "Semestertillägg")).toContainText(has(signedAmount(b.vacation_supplement)));
      await expect(line(adjusted, "Sick leave")).toContainText(has(signedAmount(-b.sick_pay_deduction)));
      await expect(line(adjusted, "VAB")).toContainText(has(signedAmount(-b.vab_deduction)));
      await expect(line(adjusted, "Before tax")).toContainText(has(amount(b.adjusted_gross)));
      await expect(line(adjusted, "Tax")).toContainText(has(signedAmount(-b.tax)));
      await expect(line(adjusted, "Net")).toContainText(has(amount(b.net_monthly)));

      // A month of full parental leave: what Försäkringskassan pays, as pefigo has it, less the tax on föräldrapenning, which is column 5 of the same table.
      const leave = gross.segments!.findIndex((s) => s.breakdown.is_full_parental_leave);
      const fk = gross.segments![leave]!.breakdown;
      expect(fk.net_monthly).toBe(fk.fk_sjuk_compensation);
      expect(fk.fk_sjuk_compensation).toBeGreaterThan(LEAVE_TAX);
      expect(fk.fk_sjuk_compensation).toBeLessThan(80000);
      await stretches.nth(leave).getByRole("button").first().click();
      const onLeave = stretches.nth(leave).getByRole("table");
      await expect(onLeave.getByRole("row")).toHaveText([/^Gross salary/, /^Föräldrapenning/, /^Tax/, /^Paid out/, /^Pension/]);
      await expect(line(onLeave, "Föräldrapenning")).toContainText(has(amount(fk.fk_sjuk_compensation)));
      await expect(line(onLeave, "Tax")).toContainText(has(signedAmount(-LEAVE_TAX)));
      await expect(line(onLeave, "Tax")).toContainText("column 5");
      await expect(line(onLeave, "Tax")).toContainText("The tax on föräldrapenning");
      await expect(line(onLeave, "Paid out")).toContainText(has(amount(fk.fk_sjuk_compensation - LEAVE_TAX)));

      // The table is kept on the device: when Skatteverket can't be reached, the numbers are there all the same.
      skv.down = true;
      const before = skv.asked.filter((each) => each.startsWith("tables")).length;
      await page.reload();
      await expect(month(page)).toContainText(has(amount(now.net_monthly)));
      expect(skv.asked.filter((each) => each.startsWith("tables")).length).toBe(before);
    });

    test("a net and a gross salary are made, with each kind of part, deleted and brought back", async ({ page }) => {
      await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
      await skatteverket(page, { rates: nordvik, tables: flat });
      await openMade(page, home());
      await page.goto("/money/salaries");
      await expect(page.getByText("There are no salaries yet.")).toBeVisible();

      // A net one: what is typed is what is paid.
      await page.getByRole("link", { name: "Add a salary" }).first().click();
      const sheet = page.getByRole("dialog", { name: "New salary" });
      await expect(sheet.getByRole("button", { name: "Add the salary" })).toBeDisabled();
      await sheet.getByLabel("Name", { exact: true }).fill("Sidejob");
      await sheet.getByRole("button", { name: "Add the salary" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Sidejob" })).toBeVisible();
      await expect(month(page)).toContainText("It has no amount yet.");
      await expect(page.getByLabel("Paid", { exact: true })).toHaveValue("monthly");
      await expect(page.getByLabel("Paid: day", { exact: true })).toHaveValue("25");
      // Only a gross one has time away from work.
      await expect(part(page, "Adjustments")).toBeHidden();
      await expect(part(page, "Full parental leave")).toBeHidden();

      await page.getByRole("button", { name: "Add an amount" }).click();
      const amountSheet = page.getByRole("dialog", { name: "New amount" });
      await expect(amountSheet.getByLabel("From", { exact: true })).toHaveValue("2026-06-15");
      await amountSheet.getByLabel("Amount a month", { exact: true }).fill("12000");
      await amountSheet.getByRole("button", { name: "Add the amount" }).click();
      await expect(month(page)).toContainText(has(amount(12000)));
      await expect(part(page, "Amounts").getByRole("listitem")).toHaveCount(1);
      await expect(part(page, "Amounts")).toContainText("Applies today");

      // An End, in an Event: it counts from the Event's date.
      await page.getByRole("button", { name: "Add an End" }).click();
      const endSheet = page.getByRole("dialog", { name: "New End" });
      await endSheet.getByLabel("Event", { exact: true }).selectOption({ label: "Move (1 Mar 2027)" });
      await endSheet.getByLabel("End Date", { exact: true }).fill("+30");
      await endSheet.getByRole("button", { name: "Add the End" }).click();
      await expect(part(page, "Ends").getByRole("listitem")).toHaveText([has("From 31 Mar 2027Nothing is paid")]);
      await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "salaryEnd", fields: { date: "", offset: 30 } });

      // pefigo's check: a salary needs a name. What isn't saved stays as typed, with the reason next to it.
      const edits = (await written(page)).length;
      await page.getByLabel("Name", { exact: true }).fill("");
      await page.getByLabel("Name", { exact: true }).blur();
      await expect(page.getByRole("alert").filter({ hasText: "This can’t be empty." })).toBeVisible();
      expect((await written(page)).length).toBe(edits);
      await page.getByLabel("Name", { exact: true }).fill("Sidejob");
      await page.getByLabel("Name", { exact: true }).blur();

      // A gross one needs where it is taxed, and gets its tax from Skatteverket's table.
      await page.getByRole("link", { name: "Back" }).click();
      await expect(salaries(page)).toHaveText([inOrder(`Sidejob`, `${amount(12000)}`)]);
      await page.getByRole("link", { name: "Add a salary" }).click();
      await sheet.getByLabel("Name", { exact: true }).fill("Nordvik AB");
      await sheet.getByLabel("Its amounts are", { exact: true }).selectOption("gross");
      await expect(sheet.getByRole("button", { name: "Add the salary" })).toBeDisabled();
      await sheet.getByRole("combobox", { name: "Kommun" }).selectOption("NORDVIK");
      await expect(sheet.getByRole("button", { name: "Add the salary" })).toBeDisabled();
      await sheet.getByRole("combobox", { name: "Församling" }).selectOption("NORDVIKS");
      await sheet.getByLabel("Paid to", { exact: true }).selectOption({ label: "Checking" });
      await sheet.getByRole("button", { name: "Add the salary" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Nordvik AB" })).toBeVisible();
      await page.getByLabel("Pension account", { exact: true }).selectOption({ label: "Tjänstepension" });

      await page.getByRole("button", { name: "Add an amount" }).click();
      await amountSheet.getByLabel("Amount a month", { exact: true }).fill("50000");
      await amountSheet.getByRole("button", { name: "Add the amount" }).click();
      // 30 % of 50 000, by table 32. The pension is 4,5 % up to 7,5 inkomstbasbelopp a year, and 30 % above.
      const statement = page.getByRole("table", { name: "How June 2026 comes about" });
      await expect(month(page)).toContainText(has(amount(35000)));
      await expect(statement.getByRole("row")).toHaveText([has(`Gross salary${amount(50000)}`), /^Tax/, has(`Net${amount(35000)}`), /^Pension/]);
      await expect(line(statement, "Tax")).toContainText(has(signedAmount(-15000)));
      await expect(line(statement, "Tax")).toContainText("Table 32 of 2026, column 1");
      await expect(line(statement, "Pension")).toContainText(has(amount(0.045 * 47625 + 0.3 * 2375)));
      await expect(line(statement, "Pension")).toContainText("Into Tjänstepension.");

      // A member of the church is taxed by another table: 31 %.
      await page.getByLabel("Member of Svenska kyrkan", { exact: true }).check();
      await expect(line(statement, "Tax")).toContainText("Table 33 of 2026, column 1");
      await expect(month(page)).toContainText(has(amount(34500)));
      await page.getByLabel("Member of Svenska kyrkan", { exact: true }).uncheck();
      await expect(month(page)).toContainText(has(amount(35000)));

      // Vacation: 0,8 % of the salary a day, 25 days over 12 months.
      await page.getByRole("button", { name: "Add an adjustment" }).click();
      const adjustment = page.getByRole("dialog", { name: "New adjustment" });
      await adjustment.getByLabel("Vacation days a year", { exact: true }).fill("25");
      await adjustment.getByLabel("Sick days each time", { exact: true }).fill("2,5");
      await adjustment.getByLabel("Times sick a year", { exact: true }).fill("2");
      await adjustment.getByLabel("VAB days a year", { exact: true }).fill("6");
      await adjustment.getByRole("button", { name: "Add the adjustment" }).click();
      await expect(part(page, "Adjustments").getByRole("listitem")).toHaveText([has("25 vacation days · sick 2 × 2,5 days · 6 VAB days")]);
      await expect(statement.getByRole("row")).toHaveText([/^Gross salary/, /^Semestertillägg/, /^Sick leave/, /^VAB/, /^Before tax/, /^Tax/, /^Net/, /^Pension/]);
      await expect(line(statement, "Semestertillägg")).toContainText(has(signedAmount((50000 * 0.008 * 25) / 12)));
      await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "salaryAdjustment", fields: { vacationDays: 25, sickDays: 2.5, sickOccasions: 2, vabDays: 6, start: "2026-06-15" } });

      // Partial parental leaves needs an end, after its start.
      await part(page, "Partial parental leave").getByRole("button", { name: "Add a leave" }).click();
      const leave = page.getByRole("dialog", { name: "New leave" });
      await expect(leave.getByRole("button", { name: "Add the leave" })).toBeDisabled();
      await leave.getByLabel("Until", { exact: true }).fill("2026-06-01");
      await leave.getByLabel("Until", { exact: true }).blur();
      await expect(leave.getByRole("alert")).toContainText("The end has to be after the start");
      await expect(leave.getByRole("button", { name: "Add the leave" })).toBeDisabled();
      await leave.getByLabel("Until", { exact: true }).fill("2026-12-01");
      await leave.getByLabel("Days a year at sjukpenningnivå", { exact: true }).fill("40");
      await leave.getByLabel("Days a year at lägstanivå", { exact: true }).fill("5");
      await leave.getByLabel("Work days off a year", { exact: true }).fill("45");
      await leave.getByRole("button", { name: "Add the leave" }).click();
      await expect(part(page, "Partial parental leave").getByRole("listitem")).toHaveText([inOrder("15 Jun 2026 to 1 Dec 2026", "40 days at sjukpenningnivå · 5 days at lägstanivå · 45 work days off")]);
      await expect(statement.getByRole("row")).toHaveText([/^Gross salary/, /^Semestertillägg/, /^Sick leave/, /^VAB/, /^Föräldraledighet/, /^Before tax/, /^Tax/, /^Net/, /^Pension/]);

      // Parental leave on full time: föräldrapenning in the salary's place, which the time line shows.
      await part(page, "Full parental leave").getByRole("button", { name: "Add a leave" }).click();
      await leave.getByLabel("From", { exact: true }).fill("2027-01-01");
      await leave.getByLabel("Until", { exact: true }).fill("2027-07-01");
      await leave.getByLabel("Days a week at sjukpenningnivå", { exact: true }).fill("5");
      await leave.getByRole("button", { name: "Add the leave" }).click();
      await expect(part(page, "Full parental leave").getByRole("listitem")).toHaveText([inOrder("1 Jan 2027 to 1 Jul 2027", "5 days a week at sjukpenningnivå")]);
      const stretches = page.getByRole("list", { name: "Time line" }).getByRole("listitem");
      const away = stretches.filter({ hasText: "föräldrapenning" });
      await expect(away).toHaveCount(1);
      await away.getByRole("button").first().click();
      await expect(away.getByRole("table").getByRole("row")).toHaveText([/^Gross salary/, /^Föräldrapenning/, /^Tax/, /^Paid out/, /^Pension/]);
      // 50 000 a month is over the cap: the SGI is 10 prisbasbelopp, 573 000. 80 % of it for 5 days of 7, over 12 months: 27 285,71.
      const fk = (573000 * 0.8 * 5) / 7 / 12;
      await expect(line(away, "Föräldrapenning")).toContainText(has(amount(fk)));
      // Column 5 of table 32 takes 34 % of it: 9 277,14, which leaves 18 008,57.
      await expect(line(away, "Tax")).toContainText(has(signedAmount(-0.34 * fk)));
      await expect(line(away, "Tax")).toContainText("Table 32 of 2026, column 5: this year’s, until the later ones are out. The tax on föräldrapenning");
      await expect(line(away, "Paid out")).toContainText(has(amount(0.66 * fk)));
      await expect(away).toContainText(has(amount(0.66 * fk)));

      // A part is deleted and brought back.
      const amounts = part(page, "Amounts");
      // What was just added is still open.
      await amounts.getByRole("button", { name: "Delete this amount" }).click();
      await expect(month(page)).toContainText("It has no amount yet.");
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(amounts.getByRole("listitem")).toHaveCount(1);

      // Deleting the salary takes its parts along, and one Undo brings all of it back.
      await page.getByRole("button", { name: "Delete the salary" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Salaries" })).toBeVisible();
      await expect(salaries(page)).toHaveText([/^Sidejob/]);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(salaries(page)).toHaveText([/^Nordvik AB/, /^Sidejob/]);
      await expect(salaries(page).first()).toContainText("Gross · to Checking · Every month on the 25th");
      await salaries(page).first().getByRole("link").click();
      for (const name of ["Amounts", "Adjustments", "Partial parental leave", "Full parental leave"]) await expect(part(page, name).getByRole("listitem")).toHaveCount(1);
      await expect(statement.getByRole("row")).toHaveCount(9);

      // Switched off, it says so and still shows what it would pay.
      await page.getByLabel("Enabled", { exact: true }).uncheck();
      await expect(month(page)).toContainText("disabled, so nothing of it is paid");
      await expect(month(page).getByRole("heading")).toHaveText("Would pay this month");
      await page.getByRole("link", { name: "Back" }).click();
      await expect(salaries(page).first()).toContainText("Disabled");
      // The list says that its amount is what it would pay, where the other's is of this month.
      await expect(salaries(page).first()).toContainText("Net if switched on");
      await expect(salaries(page).first()).not.toContainText("Net this month");
      await expect(salaries(page).nth(1)).toContainText("Net this month");
    });
  });
}

test.describe("on a phone 320 px wide", () => {
  test.use({ viewport: { width: 320, height: 740 } });

  test("what a gross salary comes from is read apart: gross, tax and pension don't run into each other", async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
    await skatteverket(page, { rates: nordvik, tables: flat });
    await openMade(page, withSalaries());
    await page.goto("/money/salaries");
    const gross = salaries(page).first();
    await expect(gross).toContainText(has(amount(50000)));
    // Where each amount is written, which may be wider than the room it was given.
    const written = (what: Locator) =>
      what.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const { x, y, width, height } = range.getBoundingClientRect();
        return { x, y, width, height };
      });
    const inside = (await gross.locator(".salary-pays").boundingBox())!;
    const figures = await Promise.all((await gross.locator(".salary-pays dd").all()).map(written));
    // The net, and the three that it comes from.
    expect(figures).toHaveLength(4);
    for (const [i, one] of figures.entries()) {
      expect(one.x).toBeGreaterThanOrEqual(inside.x - 0.5);
      expect(one.x + one.width).toBeLessThanOrEqual(inside.x + inside.width + 0.5);
      // No amount is on top of another: beside it with room between, or on another line.
      for (const other of figures.slice(i + 1)) {
        const beside = one.y < other.y + other.height && other.y < one.y + one.height;
        if (beside) expect(Math.max(one.x, other.x) - Math.min(one.x + one.width, other.x + other.width)).toBeGreaterThanOrEqual(4);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test("a salary made for an Event is in it, and so are its parts", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await skatteverket(page, { rates: nordvik, tables: flat });
  await openMade(page, withSalaries());
  await page.goto("/money/salaries");
  await salaries(page).nth(1).getByRole("link").click();
  const event = (await page.getByLabel("Event", { exact: true }).locator("option", { hasText: "Move" }).getAttribute("value"))!;
  // Where an Event's own page leads to add a salary to it.
  await page.goto(`/money/salaries/new?event=${event}`);
  const sheet = page.getByRole("dialog", { name: "New salary" });
  await expect(sheet).toContainText("In the Event Move (1 Mar 2027): it is paid only if the Event happens.");
  await sheet.getByLabel("Name", { exact: true }).fill("After the move");
  await sheet.getByRole("button", { name: "Add the salary" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "After the move" })).toBeVisible();
  await expect(page.getByLabel("Event", { exact: true })).toHaveValue(event);

  // A new part starts in the salary's Event, on the Event's date.
  await page.getByRole("button", { name: "Add an amount" }).click();
  const amountSheet = page.getByRole("dialog", { name: "New amount" });
  await expect(amountSheet.getByLabel("Event", { exact: true })).toHaveValue(event);
  await amountSheet.getByLabel("Amount a month", { exact: true }).fill("20000");
  await amountSheet.getByRole("button", { name: "Add the amount" }).click();
  await expect(part(page, "Amounts").getByRole("listitem")).toHaveText([inOrder("From 1 Mar 2027", amount(20000))]);
  await expect.poll(async () => (await written(page)).at(-1)).toMatchObject({ type: "salaryAmount", fields: { event, start: "", startOffset: 0 } });
  await expect(month(page)).toContainText("Its first amount hasn’t started yet.");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(salaries(page).first()).toHaveText(inOrder("After the move", "Not started", "Move"));
});

test("while the tax table isn't on the device, a gross salary says that it is fetched, or that it couldn't be", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  let release = () => {};
  const skv = await skatteverket(page, { rates: nordvik, tables: flat, down: true });
  await openMade(page, withSalaries());

  // Skatteverket can't be reached: no numbers, the reason, and a way to try again.
  await page.goto("/money/salaries");
  await expect(salaries(page)).toHaveText([/^Nordvik AB.*The tax table couldn’t be fetched/, inOrder(`Sidejob`, `${amount(12000)}`)]);
  await expect(page.getByRole("alert").filter({ hasText: "Skatteverket can’t be reached now" })).toBeVisible();
  await salaries(page).first().getByRole("link").click();
  await expect(month(page).getByRole("alert")).toContainText("The tax table isn’t on this device yet, and Skatteverket can’t be reached now.");
  await expect(page.getByRole("list", { name: "Time line" })).toBeHidden();
  // What it is can be changed all the same.
  await expect(part(page, "Amounts").getByRole("listitem")).toHaveCount(1);

  // It answers again, slowly: the screen says that it is being fetched, and then has the numbers.
  skv.down = false;
  skv.hold = new Promise((resolve) => (release = resolve));
  await month(page).getByRole("button", { name: "Try again" }).click();
  await expect(month(page).getByRole("status")).toContainText("Fetching the tax table from Skatteverket.");
  release();
  // 50 000 and the semestertillägg of 25 days, less 30 %.
  const before = 50000 + (50000 * 0.008 * 25) / 12;
  await expect(month(page)).toContainText(has(amount(before * 0.7)));
  await expect(line(page.getByRole("table", { name: "How June 2026 comes about" }), "Tax")).toContainText("Table 32 of 2026, column 1");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(salaries(page).first()).toContainText(has(amount(before * 0.7)));
});

test("a net salary that is made gross is stored as one only when it has both a kommun and a församling", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await skatteverket(page, { rates: nordvik, tables: flat });
  await openMade(page, withSalaries());
  await page.goto("/money/salaries");
  await salaries(page).nth(1).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sidejob" })).toBeVisible();
  const edits = (await written(page)).length;
  const reason = page.getByRole("alert").filter({ hasText: "Nothing is saved until it has both." });

  // Asked to be gross, it says under the two what it needs, and nothing is stored.
  await page.getByLabel("Its amounts are", { exact: true }).selectOption("gross");
  await expect(reason).toHaveText("A gross salary needs a kommun and a församling: its tax table is theirs. Nothing is saved until it has both.");
  await page.getByRole("combobox", { name: "Kommun" }).selectOption("NORDVIK");
  await expect(reason).toHaveText("A gross salary needs a församling. Nothing is saved until it has both.");
  await expect(page.getByRole("combobox", { name: "Kommun" })).toHaveValue("NORDVIK");
  expect((await written(page)).length).toBe(edits);

  // With both, the three are stored together, and the reason is gone.
  await page.getByRole("combobox", { name: "Församling" }).selectOption("SJÖBY");
  await expect(reason).toBeHidden();
  await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "salary", fields: { kommun: "NORDVIK", forsamling: "SJÖBY", gross: true } });
  expect((await written(page)).length).toBe(edits + 1);
  // 12 000 less 30 %, by table 32.
  await expect(month(page)).toContainText(has(amount(8400)));

  // Another församling of the same kommun is one field.
  await page.getByRole("combobox", { name: "Församling" }).selectOption("NORDVIKS");
  await expect.poll(async () => (await written(page)).at(-1)).toEqual({ type: "salary", fields: { forsamling: "NORDVIKS" } });
});

test("a place that Skatteverket has no tax table for says so", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  // It answers, and has no rate for the place in any year.
  await skatteverket(page);
  await openMade(page, withSalaries());
  await page.goto("/money/salaries");
  await expect(salaries(page).first()).toContainText("Skatteverket has no tax table for it");
  await salaries(page).first().getByRole("link").click();
  await expect(month(page).getByRole("alert")).toContainText("Skatteverket has no tax table for NORDVIK, NORDVIKS: neither for the year, nor for the year before");
  await expect(month(page).getByRole("alert")).toContainText("no tax rate found for NORDVIK/NORDVIKS/2025");
  await expect(month(page).getByRole("button", { name: "Try again" })).toBeHidden();
});

test("someone who may only look sees every salary and changes none", async ({ browser }) => {
  const anna = await signIn(browser, unique("Anna"));
  await skatteverket(anna, { rates: nordvik, tables: flat });
  await openMade(anna, withSalaries());
  await synced(anna);
  await anna.goto("/more/sharing");
  await anna.getByLabel("Name of the economy", { exact: true }).fill("Home");
  await anna.getByLabel("Name of the economy", { exact: true }).blur();
  await anna.getByLabel("Access for the invited", { exact: true }).selectOption("viewer");
  await anna.getByRole("button", { name: "Invite someone" }).click();
  const link = await anna.getByLabel("Invitation link", { exact: true }).inputValue();
  const bert = await signIn(browser, unique("Bert"), new URL(link).pathname);
  await skatteverket(bert, { rates: nordvik, tables: flat });
  await bert.getByRole("button", { name: "Join Home" }).click();
  await expect(bert.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  await places(bert).getByRole("link", { name: "Money" }).click();
  await bert.goto("/money/salaries");
  const net = (50000 + (50000 * 0.008 * 25) / 12) * 0.7;
  await expect(salaries(bert)).toHaveText([inOrder(`Nordvik AB`, `${amount(net)}`), inOrder(`Sidejob`, `${amount(12000)}`)]);
  await expect(bert.getByRole("link", { name: "Add a salary" })).toBeHidden();
  await salaries(bert).first().getByRole("link").click();
  await expect(bert.getByRole("heading", { level: 1, name: "Nordvik AB" })).toBeVisible();
  await expect(month(bert)).toContainText(has(amount(net)));
  // Every field can be read, and none changed.
  const controls = bert.locator("main").locator("input, select, textarea");
  expect(await controls.count()).toBeGreaterThan(5);
  expect(await controls.evaluateAll((all) => all.filter((control) => !(control as HTMLInputElement).disabled).length)).toBe(0);
  for (const name of ["Add an amount", "Add an adjustment", "Add a leave", "Add an End", "Delete the salary"]) await expect(bert.getByRole("button", { name })).toBeHidden();
  await part(bert, "Amounts").getByRole("listitem").getByRole("button").first().click();
  await expect(part(bert, "Amounts").getByLabel("Amount a month", { exact: true })).toBeDisabled();
  await expect(bert.getByRole("button", { name: "Delete this amount" })).toBeHidden();
  // Nothing changed: the owner has what was imported.
  await anna.goto("/money/salaries");
  await expect(salaries(anna)).toHaveText([inOrder(`Nordvik AB`, `${amount(net)}`), inOrder(`Sidejob`, `${amount(12000)}`)]);
});
