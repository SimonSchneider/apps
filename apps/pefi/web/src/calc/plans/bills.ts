/**
 * Bills: what a Bill charges a month in the Default Currency, as Transfer
 * Templates from its Bill account, and the Bill accounts as their pages show
 * them (pefigo's bill.go).
 */
import { type Day, dateOf } from "../day.ts";
import { type Value, fixed, mapped, mean } from "../uncertain.ts";
import { chargesByMonth, chargesInYear } from "./charges.ts";
import { defaultCurrency } from "./given.ts";
import type { Household } from "./household.ts";
import type { BillAmount, PlanBill } from "./place.ts";
import { type Source, type Template, earliest, endedBy, firstEnd } from "./template.ts";

/** The first day no Bill Amount of the Bill applies, or null. */
export function billEnd(bill: PlanBill): Day | null {
  return firstEnd(bill.ends.map((e) => e.day));
}

/** An amount in the Bill Amount's currency, in the Default Currency. A rate of 0 converts nothing. */
function inDefaultCurrency(amount: BillAmount, v: Value): Value {
  if (amount.rate === 0) return v;
  const rate = amount.rate;
  return mapped([v], (s) => s.sample(v) * rate);
}

/** The Bill Amount a month, in the Default Currency. */
export function monthlyAmount(amount: BillAmount): Value {
  if (amount.period !== "yearly") return inDefaultCurrency(amount, amount.value);
  const v = amount.value;
  return inDefaultCurrency(
    amount,
    mapped([v], (s) => s.sample(v) / 12),
  );
}

/** The Bill Amount a year, in the Default Currency. */
export function yearlyAmount(amount: BillAmount): Value {
  if (amount.period === "yearly") return inDefaultCurrency(amount, amount.value);
  const v = amount.value;
  return inDefaultCurrency(
    amount,
    mapped([v], (s) => s.sample(v) * 12),
  );
}

/**
 * pefigo's billAmountConverter: the Bill with the rate of every Bill Amount
 * in another currency. It throws for a currency without a rate.
 */
export function converted(h: Household, bill: PlanBill): PlanBill {
  const currency = defaultCurrency(h.book);
  return {
    ...bill,
    amounts: bill.amounts.map((amount) => {
      if (amount.currency === "" || amount.currency === currency) return amount;
      const rate = h.given.rates[amount.currency];
      if (rate === undefined) throw new Error(`converting Bill Amounts in ${amount.currency}: no exchange rate from ${amount.currency} to ${currency}`);
      return { ...amount, rate };
    }),
  };
}

interface BillAccount {
  readonly id: string;
  readonly name: string;
  readonly from: string;
  readonly recurrence: string;
  readonly priority: number;
  readonly enabled: boolean;
}

export function billAccountsOf(h: Household): BillAccount[] {
  return h.stored.billAccounts.map((a) => ({ id: a.id, name: a.name, from: a.from ?? "", recurrence: a.recurrence, priority: a.priority ?? 0, enabled: !a.disabled }));
}

/** pefigo's GenerateTransferTemplates: one template for each Bill Amount, up to the next one, its own end or the Bill's. */
export function billTemplates(bill: PlanBill, account: BillAccount): Template[] {
  const source: Source = { type: "bill", entityId: bill.id, label: bill.name, billAccountId: account.id, billAccountName: account.name, recurrenceRow: `bill account ${account.id}` };
  const end = billEnd(bill);
  const templates: Template[] = [];
  for (const [i, amount] of bill.amounts.entries()) {
    if (endedBy(end, amount.start)) break;
    let until = earliest(amount.end, end);
    const next = bill.amounts[i + 1];
    if (next) until = earliest(until, next.start);
    templates.push({
      id: `bill:${bill.id}:${i}`,
      name: bill.name,
      from: account.from,
      to: "",
      amountType: "fixed",
      amount: monthlyAmount(amount),
      percent: 0,
      priority: account.priority,
      recurrence: account.recurrence,
      start: amount.start,
      end: until,
      enabled: account.enabled && bill.enabled,
      categoryId: bill.categoryId,
      eventId: "",
      source,
    });
  }
  return templates;
}

/** The months a recurrence is looked at: four years, so that a February with a 29th and three without are among them. */
const MONTHS_LOOKED_AT = 48;

/**
 * Whether a recurrence is one day in every month, from the month of a day on:
 * the 25th of every month and its last day are, and the 31st, the 30th and
 * the 29th, which February doesn't have, the first of every third month and a
 * day of the year aren't. false for what isn't a date pattern.
 *
 * A Bill Amount by the year takes it for granted: it is charged as a twelfth
 * on every recurrence of its Bill account, as in pefigo, which comes to the
 * yearly amount only when there are twelve of them in a year.
 */
export function oncePerMonth(recurrence: string, today: Day): boolean {
  return chargesByMonth(recurrence, today, MONTHS_LOOKED_AT)?.every((times) => times === 1) ?? false;
}

/** Whether a Bill Amount by the year charges the Bill on a day or later: each applies up to the next one, its own end or the Bill's. */
function yearlyFrom(bill: PlanBill, day: Day): boolean {
  const end = billEnd(bill);
  for (const [i, amount] of bill.amounts.entries()) {
    if (endedBy(end, amount.start)) break;
    let until = earliest(amount.end, end);
    const next = bill.amounts[i + 1];
    if (next) until = earliest(until, next.start);
    if (amount.period === "yearly" && (until === null || until > day)) return true;
  }
  return false;
}

/** What a Salary pays or a Bill charges, or why it can't be worked out. */
export interface Payment {
  readonly name: string;
  readonly eventId: string;
  readonly source: Source;
  readonly templates: Template[];
  readonly error: string | undefined;
}

/** pefigo's billPayments: by Bill account, and within one in the order given. A Bill of a Bill account that doesn't exist charges nothing. */
export function billPayments(h: Household, bills: readonly PlanBill[]): Payment[] {
  const byAccount = new Map<string, PlanBill[]>();
  for (const bill of bills) {
    const list = byAccount.get(bill.billAccountId);
    if (list === undefined) byAccount.set(bill.billAccountId, [bill]);
    else list.push(bill);
  }
  const payments: Payment[] = [];
  for (const account of billAccountsOf(h)) {
    for (const bill of byAccount.get(account.id) ?? []) {
      const source: Source = { type: "bill", entityId: bill.id, label: bill.name, billAccountId: account.id, billAccountName: account.name };
      let templates: Template[] = [];
      let error: string | undefined;
      try {
        templates = billTemplates(converted(h, bill), account);
      } catch (err) {
        error = (err as Error).message;
      }
      payments.push({ name: bill.name, eventId: bill.eventId, source, templates, error });
    }
  }
  return payments;
}

/** A Bill as its pages show it: charged as the Baseline charges it, or for a Bill of an unplanned Event, as it would be with that Event planned. */
export interface BillShown {
  id: string;
  name: string;
  /** false for a Bill of an unplanned Event. */
  inBaseline: boolean;
  /** Whether the Baseline charges it: it and its Bill account are switched on, and it is of no Event that isn't planned. Only these are in a total. */
  counted: boolean;
  /** The period of the Bill Amount it is charged by today: "monthly" or "yearly". "monthly" without one. */
  currentPeriod: string;
  /** The mean of today's Bill Amount a month, in the Default Currency. */
  monthly: number;
  /** The same a year. */
  yearly: number;
  /** Whether a Bill Amount by the year charges it today or will. */
  byTheYear: boolean;
  /** The first day no Bill Amount applies. */
  end: string | null;
  /** Why what a Bill of an unplanned Event would charge can't be worked out. Then it shows nothing charged. */
  chargeError: string | null;
}

/**
 * Why the Bills by the year of a Bill account aren't charged their yearly
 * amount in a year: the Bill account doesn't pay once a month, and each is
 * charged a twelfth every time it pays.
 */
export interface YearlyOff {
  /** How often the Bill account pays in the twelve months that start with this one, which is how many twelfths of its yearly amount each of them is charged. */
  times: number;
  /** The Bills by the year, as the account lists them. */
  bills: string[];
}

export interface BillAccountShown {
  id: string;
  name: string;
  /** By what they charge a month today, the most first. */
  bills: BillShown[];
  /** What its counted Bills charge a month today, and a year. */
  monthly: number;
  yearly: number;
  /** Set where it has Bills by the year and doesn't pay once a month. Its numbers are the same either way. */
  yearlyOff: YearlyOff | null;
}

/** The Bill Amount a Bill is charged by on a day: of those that apply, the one that starts last. */
function currentAmount(bill: PlanBill, day: Day): BillAmount | undefined {
  if (endedBy(billEnd(bill), day)) return undefined;
  let current: BillAmount | undefined;
  for (const amount of bill.amounts) {
    if (amount.start > day || (amount.end !== null && amount.end <= day)) continue;
    if (current === undefined || amount.start >= current.start) current = amount;
  }
  return current;
}

/**
 * Every Bill account, by name and ID, with its Bills (pefigo's
 * loadBillAccounts). It throws when a Bill of the Baseline has a Bill Amount
 * in a currency without a rate.
 */
export function billAccounts(h: Household): BillAccountShown[] {
  const today = h.today;
  const byAccount = new Map<string, BillShown[]>();
  const off = new Set(h.stored.billAccounts.filter((account) => account.disabled).map((account) => account.id));
  for (const own of h.ownDates().bills) {
    const shown = h.shownBy(own.eventId);
    let charged = shown.plans.bills.find((b) => b.id === own.id)!;
    let chargeError: string | null = null;
    try {
      charged = converted(h, charged);
    } catch (err) {
      if (shown.inBaseline) throw err;
      chargeError = (err as Error).message;
      charged = { ...charged, amounts: [] };
    }
    const current = currentAmount(charged, today);
    const end = billEnd(charged);
    const bill: BillShown = {
      id: own.id,
      name: own.name,
      inBaseline: shown.inBaseline,
      counted: shown.inBaseline && own.enabled && !off.has(own.billAccountId),
      currentPeriod: current?.period ?? "monthly",
      monthly: mean(current ? monthlyAmount(current) : fixed(0)),
      yearly: mean(current ? yearlyAmount(current) : fixed(0)),
      byTheYear: yearlyFrom(charged, today),
      end: end === null ? null : dateOf(end),
      chargeError,
    };
    const list = byAccount.get(own.billAccountId);
    if (list === undefined) byAccount.set(own.billAccountId, [bill]);
    else list.push(bill);
  }
  return h.stored.billAccounts.map((account) => {
    const bills = (byAccount.get(account.id) ?? []).sort((a, b) => (a.monthly > b.monthly ? -1 : b.monthly > a.monthly ? 1 : 0));
    const counted = bills.filter((bill) => bill.counted);
    const byTheYear = bills.filter((bill) => bill.byTheYear).map((bill) => bill.id);
    // A recurrence that isn't a date pattern is never charged, which the forecast says.
    const times = byTheYear.length === 0 || oncePerMonth(account.recurrence, today) ? undefined : chargesInYear(account.recurrence, today);
    return {
      id: account.id,
      name: account.name,
      bills,
      monthly: counted.reduce((sum, bill) => sum + bill.monthly, 0),
      yearly: counted.reduce((sum, bill) => sum + bill.yearly, 0),
      yearlyOff: times === undefined ? null : { times, bills: byTheYear },
    };
  });
}

/** What every counted Bill charges a month today, and a year: the Bill accounts' totals added up. It throws as `billAccounts` does. */
export function billTotals(h: Household): { monthly: number; yearly: number } {
  const accounts = billAccounts(h);
  return { monthly: accounts.reduce((sum, account) => sum + account.monthly, 0), yearly: accounts.reduce((sum, account) => sum + account.yearly, 0) };
}
