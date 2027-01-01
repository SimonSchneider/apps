// An economy as the app's screens make one: every type of the schema, with the
// fields that each screen writes for a new thing and nothing else, so that what
// a screen leaves empty is empty here too. Each maker names the screen it
// follows: when a screen writes something else, this has to follow.
//
// The ids are the store's random ones. "Today" is 15 June 2026 wherever a
// screen starts from today, and every thing is made a minute after the last,
// as nobody makes two in one moment. Nothing here is anyone's data.
import type { Store } from "platform/sync/store.ts";
import { createEconomy } from "../src/model/economy.ts";
import { balanceId, rateId } from "../src/model/ids.ts";
import { defaults, type Types } from "../src/schema.gen.ts";

export const MADE_TODAY = "2026-06-15";

type Part = "salaryAmount" | "salaryAdjustment" | "partialLeave" | "fullLeave" | "salaryEnd" | "billAmount" | "billEnd";

/**
 * Makes it all. With `onto`, in an economy that is there already, which came from pefigo, and with a transfer
 * to one of its accounts and a balance of it: what was made here refers to what wasn't, and the other way around.
 */
export function madeInApp(store: Store, onto?: { economy: string; account: string; transfer: string }) {
  let clock = Date.parse("2026-06-15T08:00:00Z");
  /** Date.now() at the moment a thing is made. */
  const now = (): number => (clock += 60_000);
  const today = MADE_TODAY;

  // Start.tsx, and then the Currency and Forecast settings, which write one field each. The currency was
  // another for a while, and is the krona again: with no rates yet, settings/rates.ts countIn writes only this.
  const id = onto?.economy ?? createEconomy(store, "Vårt hem");
  const economy = () => store.get("economy", id)!;
  store.update(economy(), { currency: "EUR" });
  store.update(economy(), { currency: "SEK" });
  store.update(economy(), { forecastSamples: 500 });
  store.update(economy(), { forecastInterval: "*-*-01" });
  store.update(economy(), { forecastStartDays: "*-*-25" });

  // settings/rates.ts putRate: one that was fetched has its day, one typed by hand has none.
  store.put("rate", rateId(id, "EUR"), id, { currency: "EUR", rate: 11.4725, date: "2026-06-12" });
  store.put("rate", rateId(id, "USD"), id, { currency: "USD", rate: 10.5, date: "" });

  // settings/Groups.tsx: a name, and a color or none, which is the automatic one.
  const group = (kind: "accountType" | "category", name: string, color: string) => store.create(kind, id, { name, color, createdAt: now() });
  const everyday = group("accountType", "Everyday", "");
  const invested = group("accountType", "Invested", "#1f66c1");
  const housing = group("category", "Housing", "");
  const food = group("category", "Food", "#b4500c");

  // settings/SpecialDates.tsx and YearlyParams.tsx. The first year starts with nothing in its numbers.
  store.create("specialDate", id, { name: "Retirement", date: "2050-01-01", color: "", createdAt: now() });
  store.create("specialDate", id, { name: "Loan paid", date: "2040-07-01", color: "#087d73", createdAt: now() });
  store.create("yearlyParams", id, { start: "2025-01-01", inkomstbasbelopp: null, prisbasbelopp: null, schablonranta: null, iskFribelopp: null, createdAt: now() });
  store.create("yearlyParams", id, { start: "2026-01-01", inkomstbasbelopp: 83400, prisbasbelopp: 59200, schablonranta: 0.0355, iskFribelopp: 300000, createdAt: now() });

  // future/events/NewEvent.tsx: planned unless it says otherwise.
  const event = (name: string, date: string, planned: boolean) => store.create("event", id, { name, date, unplanned: !planned, createdAt: now() });
  const move = event("Move", "2027-03-01", true);
  const sabbatical = event("A year off", "2028-09-01", false);

  // accounts/NewAccount.tsx: the Event only when it was opened from one.
  const account = (name: string, accountType: string | null, startup: boolean, inEvent: string | null = null) =>
    store.create("account", id, { name, accountType, startup, ...(startup ? { taxRate: 0.15, valuationDiscount: 0.5 } : {}), ...(inEvent === null ? {} : { event: inEvent }), createdAt: now() });
  const checking = account("Checking", everyday, false);
  const savings = account("Savings", null, false);
  const isk = account("Funds", invested, false);
  const mortgage = account("Mortgage", null, false, move);
  const shares = account("Shares", invested, true);
  const maybe = account("Shares, maybe", null, true, sabbatical);
  // What its page has besides: each field is one edit.
  store.update(store.get("account", isk)!, { isk: true });
  store.update(store.get("account", isk)!, { category: food });
  store.update(store.get("account", savings)!, { upperLimit: 50000 });
  store.update(store.get("account", savings)!, { payoutPattern: "*-12-31" });
  store.update(store.get("account", savings)!, { payoutTo: checking });

  // balances/write.ts record: an amount as it is typed, which may be uncertain.
  const balance = (of: string, date: string, amount: string) => store.put("balance", balanceId(of, date), id, { account: of, date, amount });
  balance(checking, "2026-05-01", "21500.50");
  balance(checking, "2026-06-01", "24300");
  balance(savings, "2026-06-01", "uniform(47000,48000)");
  balance(isk, "2026-06-01", "310000");
  balance(mortgage, "2027-03-01", "-2400000");
  if (onto) balance(onto.account, "2026-06-01", "1234.5");

  // accounts/Growth.tsx: fixed at nothing from today, or from the day of the account's Event. The rest is typed on its row.
  const flat = store.create("growth", id, { account: checking, model: "fixed", rate: "0", volatility: "0", start: today, createdAt: now() });
  const funds = store.create("growth", id, { account: isk, model: "fixed", rate: "0", volatility: "0", start: today, createdAt: now() });
  store.update(store.get("growth", funds)!, { model: "lognormal" });
  store.update(store.get("growth", funds)!, { rate: "normal(0.07,0.015)" });
  store.update(store.get("growth", funds)!, { volatility: "0.16" });
  const first = store.create("growth", id, { account: savings, model: "fixed", rate: "0", volatility: "0", start: today, createdAt: now() });
  store.update(store.get("growth", first)!, { rate: "0.02" });
  store.update(store.get("growth", first)!, { start: "2026-01-01" });
  store.update(store.get("growth", first)!, { end: "2027-01-01" });
  const loan = store.create("growth", id, { account: mortgage, model: "fixed", rate: "0", volatility: "0", start: "", startOffset: 0, event: move, createdAt: now() });
  store.update(store.get("growth", loan)!, { rate: "0.035" });
  store.update(store.get("growth", loan)!, { endOffset: 3650 });

  // money/transfers/NewTransfer.tsx: every month on today's day from today, or from its Event's day. No amount is 0.
  const transfer = (name: string, from: string | null, to: string | null, more: Partial<Types["transfer"]> = {}) =>
    store.create("transfer", id, { name, from, to, amountType: "fixed", amount: "0", percent: 0, priority: 0, recurrence: "*-*-15", onceOffset: null, start: today, startOffset: null, disabled: false, event: null, createdAt: now(), ...more });
  const empty = transfer("Nothing yet", null, null);
  const rent = transfer("Rent", checking, null, { amount: "9500", recurrence: "*-*-last" });
  const saving = transfer("Saving", checking, savings, { amountType: "percent", percent: 0.1 });
  const card = transfer("Meal card", null, checking, { amount: "normal(1900,100)", disabled: true });
  const interest = transfer("Interest", checking, mortgage, { amount: "7000", start: "", startOffset: 0, event: move });
  const deposit = transfer("Deposit", savings, null, { amount: "300000", recurrence: "", onceOffset: -14, start: "", startOffset: -14, event: move });
  const gift = transfer("A gift", null, checking, { amount: "5000", recurrence: "2026-09-01", start: "2026-09-01" });
  if (onto) {
    transfer("To the old account", savings, onto.account, { amount: "100" });
    // The page of a transfer that came from pefigo: it goes to an account that was made here, and has an End.
    store.update(store.get("transfer", onto.transfer)!, { to: savings });
    store.create("transferEnd", id, { transfer: onto.transfer, date: "2031-01-01", offset: null, event: null, createdAt: now() });
  }
  // Its page: the category, the priority and the switch that leaves it out of Cashflows.
  store.update(store.get("transfer", rent)!, { category: housing });
  store.update(store.get("transfer", saving)!, { priority: 2 });
  store.update(store.get("transfer", card)!, { noCashflow: true });

  // money/transfers/Ends.tsx: in the transfer's Event unless its form picks another.
  store.create("transferEnd", id, { transfer: saving, date: "2030-01-01", offset: null, event: null, createdAt: now() });
  store.create("transferEnd", id, { transfer: interest, date: "", offset: 3650, event: move, createdAt: now() });
  store.create("transferEnd", id, { transfer: rent, date: "", offset: 0, event: move, createdAt: now() });

  // money/salaries/NewSalary.tsx: the 25th, first in line. Where it is taxed only when its amounts are before tax.
  const salary = (name: string, to: string | null, gross: boolean, inEvent: string | null = null) =>
    store.create("salary", id, { name, to, gross, ...(gross && { kommun: "MADEUP", forsamling: "MADEUP FÖRSAMLING" }), recurrence: "*-*-25", priority: 0, event: inEvent, createdAt: now() });
  const acme = salary("Acme", checking, true);
  const net = salary("Side job", null, false);
  const next = salary("New job", checking, true, sabbatical);
  const bonus = salary("Bonus", checking, false, move);
  // Its page: the pension's account, the church, the category, the switch, and paid once, some days after its Event.
  store.update(store.get("salary", bonus)!, { recurrence: "", onceOffset: 45 });
  store.update(store.get("salary", bonus)!, { disabled: true });
  store.update(store.get("salary", acme)!, { pension: isk });
  store.update(store.get("salary", acme)!, { church: true });
  store.update(store.get("salary", net)!, { category: food });

  // money/salaries/Parts.tsx NewPart, for a Salary's and a Bill's parts: every field of the type as it is when
  // nothing was written, what its kind starts with, and its first day: today, or the day of its parent's Event.
  const part = <T extends Part>(type: T, owner: "salary" | "bill", parent: string, inEvent: string | null, blank: Partial<Types[T]>, typed: Partial<Types[T]> = {}) => {
    const starts = type.endsWith("End") ? (inEvent === null ? { date: today } : { offset: 0 }) : inEvent === null ? { start: today } : { startOffset: 0 };
    return store.create(type, id, { ...defaults[type], ...blank, [owner]: parent, event: inEvent, ...starts, ...typed, createdAt: now() } as unknown as Partial<Types[T]>);
  };
  part("salaryAmount", "salary", acme, null, { amount: "0" }, { amount: "52000", start: "2025-01-01" });
  part("salaryAmount", "salary", acme, move, { amount: "52000" }, { amount: "56000" });
  part("salaryAmount", "salary", net, null, { amount: "0" });
  part("salaryAmount", "salary", bonus, move, { amount: "0" }, { amount: "20000" });
  part("salaryAmount", "salary", next, sabbatical, { amount: "0" }, { amount: "uniform(60000,64000)" });
  const none = { vacationDays: 0, sickDays: 0, sickOccasions: 0, vabDays: 0 };
  part("salaryAdjustment", "salary", acme, null, none);
  part("salaryAdjustment", "salary", acme, move, none, { vacationDays: 25, sickDays: 2, sickOccasions: 3, vabDays: 4.5, startOffset: 30 });
  part("partialLeave", "salary", acme, null, { sjukDays: 0, lagstaDays: 0, skippedDays: 0 }, { start: "2026-08-01", end: "2026-12-01", sjukDays: 40, lagstaDays: 5, skippedDays: 45 });
  part("partialLeave", "salary", next, sabbatical, { sjukDays: 0, lagstaDays: 0, skippedDays: 0 }, { startOffset: 10, endOffset: 100 });
  part("fullLeave", "salary", acme, null, { sjukDaysPerWeek: 0 }, { start: "2027-06-01", end: "2027-12-01", sjukDaysPerWeek: 5 });
  part("fullLeave", "salary", acme, move, { sjukDaysPerWeek: 0 }, { startOffset: 400, endOffset: 500 });
  part("salaryEnd", "salary", net, null, {}, { date: "2029-01-01" });
  part("salaryEnd", "salary", acme, sabbatical, {});

  // money/bills/NewBillAccount.tsx: the 1st, first in line. Its page has what it is paid from.
  const bills = store.create("billAccount", id, { name: "Home", from: null, recurrence: "*-*-01", priority: 0, createdAt: now() });
  const paid = store.create("billAccount", id, { name: "Subscriptions", from: checking, recurrence: "*-*-01", priority: 0, createdAt: now() });
  store.update(store.get("billAccount", paid)!, { disabled: true });

  // money/bills/NewBill.tsx: the Bill, and its first amount only if one was typed.
  const bill = (name: string, billAccount: string, category: string | null, inEvent: string | null, amount?: { amount: string; period: string; currency: string }) => {
    const made = store.create("bill", id, { name, billAccount, category, event: inEvent, createdAt: now() });
    if (amount) store.create("billAmount", id, { bill: made, ...amount, event: inEvent, ...(inEvent === null ? { start: today } : { startOffset: 0 }), createdAt: now() });
    return made;
  };
  const power = bill("Power", bills, housing, null, { amount: "850", period: "monthly", currency: "" });
  const music = bill("Music", paid, null, null, { amount: "120", period: "yearly", currency: "EUR" });
  const blank = bill("No amount yet", bills, null, null);
  const fee = bill("Fee", bills, housing, move, { amount: "3200", period: "monthly", currency: "" });
  store.update(store.get("bill", music)!, { notes: "Shared with a friend" });
  store.update(store.get("bill", music)!, { url: "https://example.com/music" });
  store.update(store.get("bill", blank)!, { disabled: true });
  // Their later amounts and Ends, from the sheet of their page: what the latest amount has, or nothing.
  part("billAmount", "bill", power, null, { amount: "850", period: "monthly", currency: "" }, { amount: "normal(900,50)", start: "2027-01-01", end: "2028-01-01" });
  part("billAmount", "bill", blank, null, { amount: "0", period: "monthly", currency: "" });
  part("billAmount", "bill", music, move, { amount: "120", period: "yearly", currency: "EUR" }, { currency: "USD", startOffset: 60, endOffset: 425 });
  part("billEnd", "bill", music, null, {}, { date: "2031-01-01" });
  part("billEnd", "bill", fee, move, {}, { offset: 1825 });

  // accounts/shares/Rounds.tsx: a day, and numbers that may all be left empty. savedAt is the time of the save.
  const round = (of: string, fields: Partial<Types["round"]>) => {
    const at = now();
    return store.create("round", id, { account: of, date: today, offset: null, event: null, valuation: null, shares: null, investment: null, ...fields, savedAt: at, createdAt: at });
  };
  round(shares, { date: "2025-03-01", valuation: 20_000_000, shares: 1_000_000, investment: 5_000_000 });
  round(shares, { date: "", offset: 200, event: move, valuation: 60_000_000, shares: 1_250_000, investment: 10_000_000 });
  round(maybe, { date: "", offset: 0, event: sabbatical });
  round(shares, {});

  // accounts/shares/Changes.tsx: the same, and the account the money moves on.
  const change = (of: string, fields: Partial<Types["shareChange"]>) => store.create("shareChange", id, { account: of, date: today, offset: null, event: null, shares: null, price: null, cash: null, ...fields, createdAt: now() });
  change(shares, { date: "2025-04-01", shares: 2000, price: 40000, cash: checking });
  change(shares, { date: "2025-04-01", shares: -500, price: 12500 });
  change(shares, { date: "", offset: 300, event: move, shares: -1000, price: 60000, cash: savings });
  change(maybe, {});

  // accounts/shares/Options.tsx: granted today, with the account that pays and the day they end. The numbers may be empty.
  const option = (fields: Partial<Types["option"]>) => store.create("option", id, { account: shares, shares: null, strike: null, source: checking, granted: today, end: "2030-06-15", ...fields, createdAt: now() });
  option({ shares: 3000, strike: 12.5, granted: "2025-01-15" });
  option({});

  return { id, flat, empty, gift, deposit };
}
