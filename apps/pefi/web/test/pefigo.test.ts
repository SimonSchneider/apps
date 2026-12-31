// What an export of pefigo becomes, rule by rule, with made-up tables.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Fields } from "platform/sync/protocol.ts";
import { dayOf } from "../src/calc/day.ts";
import { importedId, prefixOf } from "../src/model/ids.ts";
import { bookOfExport, convert, exported, NotAnExport, sameDayShareChanges, tables, toPefigo, type Converted } from "../src/model/pefigo.ts";
import { defaults } from "../src/schema.gen.ts";
import { AT, AT_MS, file, household, row, SCHEMA } from "./made.ts";

const ECONOMY = "00000000-0000-4000-8000-000000000001";
const P = prefixOf(ECONOMY);

/** The fields of the entity that one of pefigo's rows became. */
function fieldsOf(converted: Converted, oldId: string): Fields {
  const found = converted.entities.find((e) => e.id === `${P}-${oldId}`);
  assert.ok(found, `nothing came of ${oldId}`);
  return found.fields;
}

const where = (converted: Converted) => converted.problems.map((p) => p.where);

test("an id of pefigo gets the economy in front of it", () => {
  assert.equal(P, "AAAAAAAAQACAAAAAAAAAAQ");
  const c = convert(file({ account: [row.account("acc-checking-01")] }), ECONOMY);
  assert.deepEqual(c.entities.map((e) => [e.type, e.id]), [["account", "AAAAAAAAQACAAAAAAAAAAQ-acc-checking-01"]]);
  assert.equal(c.economyId, ECONOMY);
  assert.equal(c.exportedAt, AT_MS);
  assert.deepEqual(c.problems, []);
});

test("days since 1970 become dates", () => {
  const c = convert(
    file({
      event: [row.event("event-zero-day", 0), row.event("event-new-year", 20454), row.event("event-before", -1)],
      account: [row.account("acc-startup-004"), row.account("acc-checking-01")],
      startup_share_option: [row.option("option-one-000", "acc-startup-004", "acc-checking-01", { grant_date: 19782, end_date: 59 })],
      swe_yearly_params: [row.yearly("yearly-2025-00", { valid_from: 20089 })],
    }),
    ECONOMY,
  );
  assert.equal(fieldsOf(c, "event-zero-day")["date"], "1970-01-01");
  assert.equal(fieldsOf(c, "event-new-year")["date"], "2026-01-01"); // 56 years and 14 leap days
  assert.equal(fieldsOf(c, "event-before")["date"], "1969-12-31");
  assert.equal(fieldsOf(c, "option-one-000")["granted"], "2024-02-29");
  assert.equal(fieldsOf(c, "option-one-000")["end"], "1970-03-01");
  assert.equal(fieldsOf(c, "yearly-2025-00")["start"], "2025-01-01");
  assert.deepEqual(c.problems, []);
});

test("NULL is an empty text, and nothing where there is a number or another row", () => {
  const c = convert(file({ account: [row.account("acc-checking-01")], account_type: [row.accountType("type-plain-001", { color: null })], growth_model: [row.growth("growth-one-001", "acc-checking-01")] }), ECONOMY);
  assert.deepEqual(fieldsOf(c, "acc-checking-01"), {
    name: "Account acc-checking-01",
    createdAt: 1767182400123,
    upperLimit: null,
    payoutPattern: "",
    payoutTo: null,
    accountType: null,
    category: null,
    isk: false,
    event: null,
    startup: false,
    taxRate: null,
    valuationDiscount: null,
    importedAt: AT_MS,
  });
  assert.equal(fieldsOf(c, "type-plain-001")["color"], "");
  const growth = fieldsOf(c, "growth-one-001");
  assert.deepEqual([growth["start"], growth["startOffset"], growth["end"], growth["endOffset"]], ["2026-01-01", null, "", null]);
  assert.deepEqual(c.problems, []);
});

test("a row in an Event has days after the Event, not dates", () => {
  const c = convert(
    file({
      event: [row.event("event-apartment", 21244), row.event("event-moving-in", 21300)],
      account: [row.account("acc-mortgage-03", { event_id: "event-apartment" })],
      growth_model: [row.growth("growth-one-001", "acc-mortgage-03", { event_id: "event-apartment", start_date: 0, end_date: 365 })],
      transfer_template: [row.transfer("transfer-one-01", { event_id: "event-apartment", start_date: 30 })],
      // An end can be in another Event than what it ends, and counts from its own.
      transfer_template_end: [row.transferEnd("end-one-000001", "transfer-one-01", 10, { event_id: "event-moving-in" })],
      salary: [row.salary("salary-one-001")],
      salary_amount: [row.salaryAmount("amount-one-001", "salary-one-001", { event_id: "event-apartment", start_date: -5 })],
      salary_adjustment: [row.salaryAdjustment("adjust-one-001", "salary-one-001", { event_id: "event-apartment", valid_from: 7 })],
      partial_parental_leave: [row.partialLeave("partial-one-01", "salary-one-001", { event_id: "event-apartment", start_date: 1, end_date: 91 })],
      full_parental_leave: [row.fullLeave("full-one-00001", "salary-one-001", { event_id: "event-apartment", start_date: 92, end_date: 182 })],
      salary_end: [row.salaryEnd("salaryend-one1", "salary-one-001", 400, { event_id: "event-apartment" })],
      bill_account: [row.billAccount("bills-one-0001")],
      bill: [row.bill("bill-one-00001", "bills-one-0001", { event_id: "event-apartment" })],
      bill_amount: [row.billAmount("billamount-001", "bill-one-00001", { event_id: "event-apartment", start_date: 3, end_date: 33 })],
      bill_end: [row.billEnd("billend-one-01", "bill-one-00001", 500, { event_id: "event-apartment" })],
      investment_round: [row.round("round-one-0001", "acc-mortgage-03", { event_id: "event-apartment", date: 12 })],
      share_change: [row.shareChange("change-one-001", "acc-mortgage-03", { event_id: "event-apartment", date: 13 })],
    }),
    ECONOMY,
  );
  const event = `${P}-event-apartment`;
  const pick = (id: string, ...names: string[]) => names.map((name) => fieldsOf(c, id)[name]);
  assert.deepEqual(pick("growth-one-001", "event", "start", "startOffset", "end", "endOffset"), [event, "", 0, "", 365]);
  assert.deepEqual(pick("transfer-one-01", "event", "start", "startOffset", "recurrence", "onceOffset"), [event, "", 30, "*-*-01", null]);
  assert.deepEqual(pick("end-one-000001", "event", "date", "offset"), [`${P}-event-moving-in`, "", 10]);
  assert.deepEqual(pick("amount-one-001", "start", "startOffset"), ["", -5]);
  assert.deepEqual(pick("adjust-one-001", "start", "startOffset"), ["", 7]);
  assert.deepEqual(pick("partial-one-01", "start", "startOffset", "end", "endOffset"), ["", 1, "", 91]);
  assert.deepEqual(pick("full-one-00001", "start", "startOffset", "end", "endOffset"), ["", 92, "", 182]);
  assert.deepEqual(pick("salaryend-one1", "date", "offset"), ["", 400]);
  assert.deepEqual(pick("billamount-001", "start", "startOffset", "end", "endOffset"), ["", 3, "", 33]);
  assert.deepEqual(pick("billend-one-01", "date", "offset"), ["", 500]);
  assert.deepEqual(pick("round-one-0001", "date", "offset"), ["", 12]);
  assert.deepEqual(pick("change-one-001", "date", "offset"), ["", 13]);
  // The Event's own date and the account in it are as they are.
  assert.equal(fieldsOf(c, "event-apartment")["date"], "2028-03-01");
  assert.equal(fieldsOf(c, "acc-mortgage-03")["event"], event);
  assert.deepEqual(c.problems, []);
});

test("one date in an Event's recurrence is days after the Event", () => {
  const c = convert(
    file({
      event: [row.event("event-apartment", 21244)],
      transfer_template: [
        row.transfer("transfer-in-event", { event_id: "event-apartment", recurrence: "1970-01-21", start_date: 20 }),
        row.transfer("transfer-loose-1", { event_id: "event-apartment", recurrence: "1970-1-1" }),
        row.transfer("transfer-monthly", { event_id: "event-apartment", recurrence: "*-*-25" }),
        row.transfer("transfer-outside", { recurrence: "2027-06-01" }),
        row.transfer("transfer-no-date", { event_id: "event-apartment", recurrence: "1971-02-30" }),
      ],
      salary: [row.salary("salary-in-event", { event_id: "event-apartment", recurrence: "1971-01-01" })],
      bill_account: [row.billAccount("bills-one-date", { recurrence: "2027-06-01" })],
    }),
    ECONOMY,
  );
  const pick = (id: string) => [fieldsOf(c, id)["recurrence"], fieldsOf(c, id)["onceOffset"]];
  assert.deepEqual(pick("transfer-in-event"), ["", 20]); // 21 January is 20 days after 1 January
  assert.deepEqual(pick("transfer-loose-1"), ["", 0]);
  assert.deepEqual(pick("transfer-monthly"), ["*-*-25", null]);
  assert.deepEqual(pick("transfer-outside"), ["2027-06-01", null]);
  // No day of the calendar, so pefigo takes it for a pattern, which never comes.
  assert.deepEqual(pick("transfer-no-date"), ["1971-02-30", null]);
  assert.deepEqual(pick("salary-in-event"), ["", 365]);
  assert.equal(fieldsOf(c, "bills-one-date")["recurrence"], "2027-06-01");
  assert.equal("onceOffset" in fieldsOf(c, "bills-one-date"), false);
  assert.deepEqual(c.problems, []);
});

test("a fixed amount is the number alone, and an uncertain one stays as written", () => {
  const amounts = ["fixed(1500)", "fixed(12500.5)", "fixed(-2000000)", "fixed(0.1)", "fixed(0)", "uniform(100000,200000)", "normal(0.07,0.015)", "uniform(-5.5,-1)"];
  const c = convert(file({ account: [row.account("acc-checking-01")], account_snapshot: amounts.map((a, i) => row.snapshot("acc-checking-01", 20454 + i, a)) }), ECONOMY);
  assert.deepEqual(
    c.entities.filter((e) => e.type === "balance").map((e) => e.fields["amount"]),
    ["1500", "12500.5", "-2000000", "0.1", "0", "uniform(100000,200000)", "normal(0.07,0.015)", "uniform(-5.5,-1)"],
  );
  assert.deepEqual(c.problems, []);
  // The text is kept, so nothing is rounded.
  const fine = convert(file({ salary: [row.salary("salary-one-001")], salary_amount: [row.salaryAmount("amount-one-001", "salary-one-001", { amount: "fixed(0.30000000000000004)" })] }), ECONOMY);
  assert.equal(fieldsOf(fine, "amount-one-001")["amount"], "0.30000000000000004");
});

test("an amount that pefigo couldn't read is kept and reported", () => {
  const bad = ["fixed(1e3)", "uniform(2,1)", "normal(1,0)", "fixed(abc)", "1500", ""];
  const c = convert(file({ account: [row.account("acc-checking-01")], account_snapshot: bad.map((a, i) => row.snapshot("acc-checking-01", 20454 + i, a)) }), ECONOMY);
  assert.deepEqual(c.entities.filter((e) => e.type === "balance").map((e) => e.fields["amount"]), bad);
  assert.deepEqual(c.problems, [{ where: "account_snapshot.balance", what: "has a value that can’t be read", rows: 6 }]);
});

test("a balance has the id of its account and day", () => {
  const c = convert(file({ account: [row.account("acc-checking-01")], account_snapshot: [row.snapshot("acc-checking-01", 20454, "fixed(10000)"), row.snapshot("acc-checking-01", 20454, "fixed(1)")] }), ECONOMY);
  const balances = c.entities.filter((e) => e.type === "balance");
  // 20454 is fs6 in base 36.
  assert.deepEqual(balances.map((e) => [e.id, e.fields]), [[`b0fs6-${P}-acc-checking-01`, { account: `${P}-acc-checking-01`, date: "2026-01-01", amount: "10000", importedAt: AT_MS }]]);
  assert.deepEqual(c.problems, [{ where: "account_snapshot.date", what: "is there twice, and only the first one is kept", rows: 1 }]);
});

test("what pefigo has on is off here where that is the default", () => {
  const c = convert(
    file({
      event: [row.event("event-planned-1", 1, { planned: true }), row.event("event-unplanned", 1, { planned: false }), row.event("event-as-number", 1, { planned: 0 })],
      transfer_template: [row.transfer("transfer-on-0001", { enabled: 1 }), row.transfer("transfer-off-001", { enabled: false })],
      salary: [row.salary("salary-plain-01"), row.salary("salary-church-1", { enabled: 0, church_member: 1, is_gross: true })],
      bill_account: [row.billAccount("bills-off-0001", { enabled: false })],
      bill: [row.bill("bill-off-000001", "bills-off-0001", { enabled: 0 })],
      account: [row.account("acc-isk-000001", { is_isk: 1 }), row.account("acc-isk-as-bool", { is_isk: true }), row.account("acc-plain-0001", { is_isk: 0 })],
    }),
    ECONOMY,
  );
  assert.deepEqual(["event-planned-1", "event-unplanned", "event-as-number"].map((id) => fieldsOf(c, id)["unplanned"]), [false, true, true]);
  assert.deepEqual(["transfer-on-0001", "transfer-off-001", "bills-off-0001", "bill-off-000001"].map((id) => fieldsOf(c, id)["disabled"]), [false, true, true, true]);
  const pick = (id: string) => ["disabled", "church", "gross"].map((name) => fieldsOf(c, id)[name]);
  assert.deepEqual(pick("salary-plain-01"), [false, false, false]);
  assert.deepEqual(pick("salary-church-1"), [true, true, true]);
  assert.deepEqual(["acc-isk-000001", "acc-isk-as-bool", "acc-plain-0001"].map((id) => fieldsOf(c, id)["isk"]), [true, true, false]);
  assert.deepEqual(c.problems, []);
});

test("a Transfer Template with Matkort in its name is taken to be left out of the Cashflows, which pefigo has no column for", () => {
  const given = file({
    transfer_template: [
      row.transfer("transfer-card-001", { name: "Matkort" }),
      row.transfer("transfer-card-002", { name: "Lunch (Matkort), monthly" }),
      // As pefigo looks for it: as it is written, so not these.
      row.transfer("transfer-card-003", { name: "matkort" }),
      row.transfer("transfer-card-004", { name: "Mat kort" }),
      row.transfer("transfer-rent-001", { name: "Rent" }),
    ],
    // Only a Transfer Template has the switch.
    salary: [row.salary("salary-card-001", { name: "Matkort" })],
  });
  const c = convert(given, ECONOMY);
  const assumed = (oldId: string) => c.entities.find((e) => e.id === `${P}-${oldId}`)!.assumed;
  assert.deepEqual(assumed("transfer-card-001"), { noCashflow: true });
  assert.deepEqual(assumed("transfer-card-002"), { noCashflow: true });
  assert.deepEqual(["transfer-card-003", "transfer-card-004", "transfer-rent-001", "salary-card-001"].map(assumed), [undefined, undefined, undefined, undefined]);
  // The file says nothing about it, so it is no part of what the file says.
  assert.ok(c.entities.every((e) => !("noCashflow" in e.fields)));
  assert.deepEqual(c.problems, []);
  // In an economy with nothing else, it is so.
  const book = bookOfExport(c);
  assert.deepEqual(book.transfer.map((t) => [t.name, t.noCashflow]), [["Matkort", true], ["Lunch (Matkort), monthly", true], ["matkort", false], ["Mat kort", false], ["Rent", false]]);
  // And it isn't written back: the name says it to pefigo, and to the next import.
  const back = toPefigo(book).tables["transfer_template"]!;
  assert.deepEqual(back.map((r) => ({ ...r })), given.tables["transfer_template"]!.map(({ updated_at: _, ...r }) => r));
  assert.deepEqual(convert(file({ transfer_template: back }), ECONOMY).entities.map((e) => e.assumed), c.entities.filter((e) => e.type === "transfer").map((e) => e.assumed));
});

test("a Startup Share account is an account with its tax and discount", () => {
  const c = convert(file({ account: [row.account("acc-startup-004"), row.account("acc-checking-01")], startup_share_account: [row.startup("acc-startup-004", { tax_rate: 0.25, valuation_discount_factor: 0.4 })] }), ECONOMY);
  const pick = (id: string) => ["startup", "taxRate", "valuationDiscount"].map((name) => fieldsOf(c, id)[name]);
  assert.deepEqual(pick("acc-startup-004"), [true, 0.25, 0.4]);
  assert.deepEqual(pick("acc-checking-01"), [false, null, null]);
  assert.equal(c.entities.length, 2);
});

test("the times a row was made are kept as pefigo has them, and when it was saved only for a round", () => {
  const c = convert(file(household()), ECONOMY);
  // In milliseconds for some tables and in seconds for others, as pefigo writes them.
  assert.equal(fieldsOf(c, "acc-checking-01")["createdAt"], 1767182400123);
  assert.equal(fieldsOf(c, "salary-acme-0123456789abcdef0123")["createdAt"], 1767182400);
  assert.equal(fieldsOf(c, "round-one-0123456789abcdef012345")["savedAt"], 1767182400456);
  for (const e of c.entities) {
    assert.equal(e.fields["importedAt"], AT_MS);
    assert.equal("updatedAt" in e.fields, false);
    if (e.type !== "round") assert.equal("savedAt" in e.fields, false);
  }
});

test("the settings are the economy's", () => {
  const c = convert(
    file({ app_setting: [row.setting("default_currency", "SEK"), row.setting("forecast_samples", "2000"), row.setting("forecast_snapshot_interval", "*-*-01"), row.setting("forecast_start_days", "*-01-01")] }),
    ECONOMY,
  );
  assert.deepEqual(c.economy, { currency: "SEK", forecastSamples: 2000, forecastInterval: "*-*-01", forecastStartDays: "*-01-01", importedAt: AT_MS });
  assert.deepEqual(convert(file(), ECONOMY).economy, { currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "", importedAt: AT_MS });
  const odd = convert(file({ app_setting: [row.setting("forecast_samples", "many"), row.setting("theme", "dark"), row.setting("forecast_start_days", "28")] }), ECONOMY);
  assert.deepEqual(odd.economy, { currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "28", importedAt: AT_MS });
  assert.deepEqual(where(odd), ["app_setting forecast_samples", "app_setting theme", "app_setting forecast_start_days"]);
});

test("every row of the household finds its place", () => {
  const c = convert(file(household()), ECONOMY);
  assert.deepEqual(c.problems, []);
  assert.equal(c.entities.length, 30); // 33 rows, less the Startup Share row and two settings
  assert.deepEqual(c.counts, {
    accountType: 1, category: 1, account: 4, balance: 4, growth: 1, transfer: 2, transferEnd: 1, salary: 1, salaryAmount: 1, salaryAdjustment: 1,
    partialLeave: 1, fullLeave: 1, salaryEnd: 1, billAccount: 1, bill: 1, billAmount: 1, billEnd: 1, round: 1, shareChange: 1, option: 1,
    event: 1, specialDate: 1, yearlyParams: 1, rate: 0,
  });
  assert.equal(Object.values(c.rows).reduce((a, b) => a + b), 33);
  // 12 500.5 on the checking account, the middle of 100 000 and 200 000 in savings, and the mortgage. Not the shares.
  assert.deepEqual(c.latest, { total: 12500.5 + 150000 - 2000000, accounts: 3, withoutBalance: 0, unreadable: 0 });
  assert.equal(c.checks, undefined);
  const refs = fieldsOf(c, "transfer-rent-0123456789abcdef01");
  assert.equal(refs["order"], 0);
  assert.equal(refs["from"], `${P}-acc-checking-01`);
  assert.equal(refs["category"], `${P}-category-housing-0123456789abcde`);
  // The longest id that pefigo makes still fits: 22, a dash and 32.
  assert.equal((refs["category"] as string).length, 55);
});

test("the file of the export script has numbers to check against", () => {
  const made = { format: "pefigo", version: 1, ...file(household()), checks: { rows: { account: 4, account_snapshot: 4 }, rows_left_out: { api_cache: 12 }, latest_balances_total: { total: -1837499.5, accounts: 3, without_snapshot: 0, unreadable: 0 } } };
  const c = convert(made, ECONOMY);
  assert.deepEqual(c.checks, { rows: { account: 4, account_snapshot: 4 }, latest: { total: -1837499.5, accounts: 3, withoutBalance: 0, unreadable: 0 } });
  assert.deepEqual(c.problems, []);
});

test("what pefigo fetched or worked out is left out without a word, and what is unknown is reported", () => {
  const c = convert(
    {
      ...file({ account: [row.account("acc-checking-01", { nickname: "Main", legacy: null })] }),
      tables: { ...file({ account: [row.account("acc-checking-01", { nickname: "Main", legacy: null })] }).tables, api_cache: [{ key: "a" }], favicon_cache: [{ domain: "a" }], forecast_cache: [{ id: 1 }], user: [], schema_migrations: [{ version: "0034" }], gift: [{ id: "one" }, { id: "two" }], empty_new_table: [] },
    },
    ECONOMY,
  );
  assert.deepEqual(c.problems, [
    { where: "gift", what: "is a table that pefi doesn’t know, and is left out", rows: 2 },
    { where: "account.nickname", what: "is a column that pefi doesn’t know, and is left out", rows: 1 },
  ]);
  assert.equal(c.entities.length, 1);
});

test("a newer schema is read, and said to be newer", () => {
  const c = convert({ ...file(household()), schema_version: "0035_gifts.sql" }, ECONOMY);
  assert.equal(c.entities.length, 30);
  assert.deepEqual(where(c), ["schema_version"]);
  assert.equal(c.schemaVersion, "0035_gifts.sql");
});

test("what isn't an export is refused", () => {
  const refused = (given: unknown, message: RegExp) => assert.throws(() => convert(given, ECONOMY), (e) => e instanceof NotAnExport && message.test(e.message), JSON.stringify(given)?.slice(0, 80));
  refused(null, /holds something else/);
  refused([], /holds something else/);
  refused("pefigo", /holds something else/);
  refused({}, /which schema/);
  refused({ app: "pefi", version: 1, entities: [] }, /which schema/); // the framework's own backup
  refused({ ...file(), format: "butterbean" }, /another app/);
  refused({ ...file(), schema_version: "latest" }, /which schema/);
  refused({ ...file(), exported_at: "yesterday" }, /when it was made/);
  refused({ ...file(), exported_at: "2026-01-01" }, /when it was made/);
  refused({ ...file(), tables: [] }, /no tables/);
  refused({ ...file(), tables: { ...file().tables, account: {} } }, /table account isn’t a list of rows/);
  refused({ ...file(), tables: { ...file().tables, account: [1] } }, /table account isn’t a list of rows/);
  const { account_snapshot: _, bill: __, ...rest } = file().tables;
  refused({ ...file(), tables: rest }, /no table account_snapshot, bill\./);
});

test("an export of an older schema is refused, as it stores dates and ends in other ways", () => {
  for (const version of ["0033_account_event.sql", "0001_init.sql", "0000"]) {
    assert.throws(() => convert({ ...file(), schema_version: version }, ECONOMY), (e) => e instanceof NotAnExport && /older than 0034_share_change_cash_account\.sql/.test(e.message));
  }
  assert.equal(convert({ ...file(), schema_version: SCHEMA }, ECONOMY).problems.length, 0);
});

test("the time of the export is read in any zone", () => {
  assert.equal(convert(file({}, "2026-01-01T13:00:00+01:00"), ECONOMY).exportedAt, AT_MS);
  assert.equal(convert(file({}, "2026-01-01T12:00:00.250Z"), ECONOMY).exportedAt, AT_MS + 250);
  assert.equal(convert(file({}, AT), ECONOMY).exportedAt, Date.UTC(2026, 0, 1, 12));
});

test("rows that can't be kept whole are reported", () => {
  const long = "n".repeat(300);
  const c = convert(
    file({
      account: [
        row.account("acc-checking-01", { type_id: "type-gone-0001", owner_id: "someone" }),
        row.account("bad id!"),
        row.account("acc-checking-01", { name: "Again" }),
        row.account("acc-long-name-1", { name: long, balance_upper_limit: "much" }),
        { id: "acc-bare-000001" },
      ],
      account_snapshot: [row.snapshot("acc-nowhere-001", 20454, "fixed(1)"), row.snapshot("acc-checking-01", 20454.5, "fixed(1)"), { account_id: 7, date: 1, balance: "fixed(1)" }],
      startup_share_account: [row.startup("acc-nowhere-001")],
      event: [row.event("event-no-date-1", null as unknown as number)],
      special_date: [row.specialDate("day-wrong-0001", "2027-02-30")],
      transfer_template: [row.transfer("transfer-odd-001", { recurrence: "monthly" })],
    }),
    ECONOMY,
  );
  const said = Object.fromEntries(c.problems.map((p) => [`${p.where}: ${p.what}`, p.rows]));
  assert.deepEqual(said, {
    "account.type_id: refers to a row of account_type that isn’t in the file": 1,
    "account.owner_id: has a value, which pefi doesn’t keep": 1,
    "account.id: is an id that pefi can’t keep, and the row is left out": 1,
    "account.id: is there twice, and only the first one is kept": 1,
    "account.name: is longer than the 200 characters that pefi keeps, and is cut": 1,
    "account.balance_upper_limit: has a value that can’t be read": 1,
    "account.name: is empty, where pefigo always has a value": 1,
    "account.is_isk: is empty, where pefigo always has a value": 1,
    "account_snapshot.account_id: refers to a row of account that isn’t in the file": 1,
    "account_snapshot.date: has a value that can’t be read": 1,
    "account_snapshot.account_id: has a value that can’t be read": 1,
    "startup_share_account.account_id: refers to a row of account that isn’t in the file, and the row is left out": 1,
    "event.date: is empty, where pefigo always has a value": 1,
    "special_date.date: has a value that can’t be read": 1,
    "transfer_template.recurrence: isn’t a date pattern. It is kept as it is": 1,
  });
  // What refers to nothing is kept as it is, as pefigo has it.
  assert.equal(fieldsOf(c, "acc-checking-01")["accountType"], `${P}-type-gone-0001`);
  assert.equal(fieldsOf(c, "acc-checking-01")["name"], "Account acc-checking-01");
  assert.equal((fieldsOf(c, "acc-long-name-1")["name"] as string).length, 200);
  assert.equal(fieldsOf(c, "day-wrong-0001")["date"], "2027-02-30");
  assert.equal(fieldsOf(c, "transfer-odd-001")["recurrence"], "monthly");
  assert.equal(c.counts.account, 3);
  assert.equal(c.counts.balance, 1);
});

/** The columns of every table in pefigo's schema, read from the copy of it that the export script is tested with. */
function schemaOfPefigo(): Map<string, string[]> {
  const sql = readFileSync(new URL("../../tools/schema-0034.sql", import.meta.url), "utf8");
  const found = new Map<string, string[]>();
  for (const [, name, body] of sql.matchAll(/CREATE TABLE "?(\w+)"? \(([^;]*)\);/g)) {
    // A comma inside brackets is in a key of two columns, and not between two columns.
    const parts = body!.replace(/\([^()]*\)/g, "").split(",");
    const columns = parts.map((part) => part.trim().split(/\s+/)[0]!).filter((word) => word !== "" && !["FOREIGN", "PRIMARY", "UNIQUE", "CHECK"].includes(word));
    found.set(name!, columns);
  }
  return found;
}

test("every table of pefigo and every column has a home or a reason", () => {
  const schema = schemaOfPefigo();
  assert.equal(schema.size, 30);
  assert.equal(exported.length, 25);
  // The five that hold nothing to move: what pefigo fetched or worked out, its unused users, and the migrator's notes.
  assert.deepEqual([...schema.keys()].filter((name) => !exported.includes(name)).sort(), ["api_cache", "favicon_cache", "forecast_cache", "schema_migrations", "user"]);
  const special: Record<string, string[]> = { account_snapshot: ["account_id", "date", "balance"], startup_share_account: ["account_id", "tax_rate", "valuation_discount_factor"], app_setting: ["key", "value"] };
  for (const name of exported) {
    const known = special[name] ?? ["id", ...Object.keys(tables[name]!.columns)];
    assert.deepEqual([...schema.get(name)!].sort(), [...known].sort(), name);
  }
  for (const [name, { columns }] of Object.entries(tables)) {
    for (const [column, c] of Object.entries(columns)) if (c.is === "dropped") assert.ok(c.why.length > 20, `${name}.${column}`);
  }
  // The made-up rows of these tests have every one of the columns, and none is unknown.
  const made = file(household());
  for (const name of exported) assert.deepEqual(Object.keys(made.tables[name]![0]!).sort(), [...schema.get(name)!].sort(), name);
  assert.deepEqual(convert(made, ECONOMY).problems, []);
});

test("every field of pefi has a column of pefigo or a reason", () => {
  const types = defaults as unknown as Record<string, Record<string, unknown>>;
  for (const [name, { type, columns, without }] of Object.entries(tables)) {
    const homes = new Set<string>(["importedAt"]);
    for (const c of Object.values(columns)) {
      if (c.is === "dropped") continue;
      homes.add(c.field);
      if ((c.is === "day" || c.is === "pattern") && (c.is === "day" ? c.offset : c.once)) homes.add((c.is === "day" ? c.offset : c.once)!);
    }
    const lacking = Object.keys(types[type]!).filter((field) => !homes.has(field));
    assert.deepEqual(lacking.sort(), Object.keys(without ?? {}).sort(), `${name}: the fields of ${type} without a column`);
    for (const [field, why] of Object.entries(without ?? {})) assert.ok(why.length > 20, `${name}: ${field}`);
  }
  // What toPefigo writes has none of them.
  const back = toPefigo(bookOfExport(convert(file(household()), ECONOMY)));
  for (const [name, { without }] of Object.entries(tables)) for (const r of back.tables[name]!) for (const field of ["importedAt", ...Object.keys(without ?? {})]) assert.equal(field in r, false, `${name}.${field}`);
});

test("an export comes back as it was", () => {
  const given = file(household());
  const back = toPefigo(bookOfExport(convert(given, ECONOMY)));
  assert.equal(back.schema_version, SCHEMA);
  assert.equal(back.exported_at, AT);
  const sorted = (rows: Record<string, unknown>[]) =>
    rows
      .map((r) => {
        const { updated_at, ...rest } = r;
        return "pre_money_shares" in r ? r : rest;
      })
      .sort((a, b) => (JSON.stringify([a["id"] ?? a["account_id"] ?? a["key"], a["date"]]) < JSON.stringify([b["id"] ?? b["account_id"] ?? b["key"], b["date"]]) ? -1 : 1));
  for (const name of exported) assert.deepEqual(sorted(back.tables[name]!), sorted(given.tables[name]!), name);
  // In an Event, the one date is written back as pefigo stores it.
  const deposit = back.tables["transfer_template"]!.find((r) => r["id"] === "transfer-deposit-0123456789abcde")!;
  assert.deepEqual([deposit["recurrence"], deposit["start_date"], deposit["event_id"]], ["1970-01-21", 20, "event-apartment"]);
});

test("Transfer Templates made in the same moment keep the order pefigo stored them in", () => {
  // The file has a table's rows as pefigo stored them, which is no order of the ids.
  const stored = [
    row.transfer("transfer-z-first", { created_at: 100 }),
    row.transfer("transfer-m-alone", { created_at: 200 }),
    row.transfer("transfer-y-second", { created_at: 100 }),
    row.transfer("transfer-a-third", { created_at: 100 }),
    row.transfer("transfer-b-early", { created_at: 50 }),
  ];
  const c = convert(file({ transfer_template: stored, salary: [row.salary("salary-one-001")] }), ECONOMY);
  const order = (converted: Converted) => Object.fromEntries(converted.entities.filter((e) => e.type === "transfer").map((e) => [e.id.slice(P.length + 1), e.fields["order"]]));
  // The place among the rows of the same created_at, and so nearly always 0.
  assert.deepEqual(order(c), { "transfer-z-first": 0, "transfer-m-alone": 0, "transfer-y-second": 1, "transfer-a-third": 2, "transfer-b-early": 0 });
  // Only a Transfer Template has one, and pefigo has no column for it.
  assert.equal("order" in fieldsOf(c, "salary-one-001"), false);
  assert.deepEqual(c.problems, []);

  // Back, the rows of one moment are in that order again, and the moments in theirs.
  const back = toPefigo(bookOfExport(c)).tables["transfer_template"]!;
  assert.deepEqual(back.map((r) => r["id"]), ["transfer-b-early", "transfer-z-first", "transfer-y-second", "transfer-a-third", "transfer-m-alone"]);
  assert.equal(back.some((r) => "order" in r), false);
  // So what comes back says the same again.
  assert.deepEqual(order(convert(file({ transfer_template: back }), ECONOMY)), order(c));

  // A later export without one of them keeps the others where they were among each other.
  const later = convert(file({ transfer_template: stored.filter((r) => r["id"] !== "transfer-z-first") }), ECONOMY);
  assert.deepEqual(order(later), { "transfer-m-alone": 0, "transfer-y-second": 0, "transfer-a-third": 1, "transfer-b-early": 0 });
  assert.deepEqual(toPefigo(bookOfExport(later)).tables["transfer_template"]!.map((r) => r["id"]), ["transfer-b-early", "transfer-y-second", "transfer-a-third", "transfer-m-alone"]);

  // One made here has no place: it comes after those of its moment that have one.
  c.entities.push({ type: "transfer", id: "a-made-here-0123456789", fields: { name: "New", createdAt: 100 } });
  assert.deepEqual(toPefigo(bookOfExport(c)).tables["transfer_template"]!.map((r) => r["id"]).slice(1, 5), ["transfer-z-first", "transfer-y-second", "transfer-a-third", "a-made-here-0123456789"]);
});

test("several share changes of one account on one day all go back, though pefigo's table takes one", () => {
  const given = file({
    account: [row.account("acc-shares-0001"), row.account("acc-shares-0002")],
    startup_share_account: [row.startup("acc-shares-0001"), row.startup("acc-shares-0002")],
    event: [row.event("event-exit-0001", 21000), row.event("event-exit-0002", 21500)],
    share_change: [
      row.shareChange("change-0000001", "acc-shares-0001", { date: 20500 }),
      // Another account on that day, and the same account on another day: neither is a second one.
      row.shareChange("change-0000002", "acc-shares-0002", { date: 20500 }),
      row.shareChange("change-0000003", "acc-shares-0001", { date: 20501 }),
      // As pefigo stores it, the day of one in an Event is the days after it: these two are both at 30, of different Events.
      row.shareChange("change-0000004", "acc-shares-0001", { date: 30, event_id: "event-exit-0001" }),
      row.shareChange("change-0000005", "acc-shares-0001", { date: 30, event_id: "event-exit-0002" }),
    ],
  });
  const c = convert(given, ECONOMY);
  assert.deepEqual(c.problems, []);
  // The export of a pefigo has none on the same day but through the quirk of the Events.
  assert.equal(sameDayShareChanges(bookOfExport(c)), 1);
  // Two more that were made here, on the day of the first.
  for (const id of ["made-here-change-0001", "made-here-change-0002"]) c.entities.push({ type: "shareChange", id, fields: { account: importedId(ECONOMY, "acc-shares-0001")!, date: "2026-02-16", shares: 5, price: 50, createdAt: 7 } });
  const book = bookOfExport(c);
  assert.equal(dayOf("2026-02-16"), 20500);
  assert.equal(sameDayShareChanges(book), 3);
  const back = toPefigo(book).tables["share_change"]!;
  assert.deepEqual(back.map((r) => [r["id"], r["account_id"], r["date"]]), [
    ["change-0000001", "acc-shares-0001", 20500],
    ["change-0000002", "acc-shares-0002", 20500],
    ["change-0000003", "acc-shares-0001", 20501],
    ["change-0000004", "acc-shares-0001", 30],
    ["change-0000005", "acc-shares-0001", 30],
    ["made-here-change-0001", "acc-shares-0001", 20500],
    ["made-here-change-0002", "acc-shares-0001", 20500],
  ]);
  // And pefi reads every one of them back.
  const again = convert(file({ ...given.tables, share_change: back }), ECONOMY);
  assert.deepEqual(again.problems, []);
  assert.equal(again.counts.shareChange, 7);
});

test("what was made here goes back with its own id", () => {
  const c = convert(file({ account: [row.account("acc-checking-01")] }), ECONOMY);
  c.entities.push({ type: "account", id: "made-here-0123456789", fields: { name: "New", payoutTo: importedId(ECONOMY, "acc-checking-01")! } });
  const accounts = toPefigo(bookOfExport(c)).tables["account"]!;
  assert.deepEqual(accounts.map((a) => [a["id"], a["cash_flow_destination_id"]]), [["acc-checking-01", null], ["made-here-0123456789", "acc-checking-01"]]);
});
