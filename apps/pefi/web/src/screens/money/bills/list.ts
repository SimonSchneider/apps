// What the list of Bills says: every Bill account with its Bills, what each
// costs a month today in the Default Currency, and what they come to. The
// amounts and the totals are those of `billAccounts(h)` and `billTotals(h)`:
// nothing is added up here.
import type { Row } from "platform/sync/store.ts";
import { dayOf } from "../../../calc/day.ts";
import { type BillAccountShown, type BillShown, type Household, type YearlyOff, billAccounts, billTotals, defaultCurrency } from "../../../calc/plans/index.ts";
import { inSentence, recurrenceSaid } from "../../../ui/fields/plain.ts";
import { timesSaid } from "../budget/entries.ts";

/**
 * Whether a Bill is charged today: it is switched off, its first End has
 * passed, it has no amount yet, none that has started or none that applies
 * today, or it is charged. Each state has the name that a Salary's has.
 */
export type BillState = "disabled" | "ended" | "empty" | "later" | "idle" | "active";

export const billStateNames: Record<BillState, string> = { disabled: "Disabled", ended: "Ended", empty: "No amount yet", later: "Not started", idle: "Nothing now", active: "Active" };

export interface BillLine {
  bill: Row<"bill">;
  /** What it costs. undefined while a rate is missing, and nothing can be worked out. */
  shown: BillShown | undefined;
  state: BillState;
  /** Whether the Baseline charges it: it and its Bill account are switched on, and it is in no Event that isn't planned. */
  counted: boolean;
  category: Row<"category"> | undefined;
  event: Row<"event"> | undefined;
  /** Who it is paid to, from its link: "Example" for https://www.example.com/pay. */
  company: string;
  /** The website that its link leads to, whose icon is shown: "www.example.com". Empty for none. */
  site: string;
  /** For a Bill by the year whose Bill account doesn't pay once a month: the warning that its year doesn't add up. */
  yearlyOff: string | undefined;
}

export interface AccountLine {
  account: Row<"billAccount">;
  /** The name of the account it pays from. undefined for none, which pefigo calls External. */
  from: string | undefined;
  /** By what they cost a month today, the most first. By name while that can't be worked out. */
  bills: BillLine[];
  /** What its counted Bills cost a month today, and a year. 0 while nothing can be worked out. */
  monthly: number;
  yearly: number;
  /** The warning that its Bills by the year don't add up over a year, as it doesn't pay once a month. */
  yearlyOff: string | undefined;
}

export interface BillList {
  accounts: AccountLine[];
  /** What every counted Bill costs a month today, and a year. 0 while nothing can be worked out. */
  monthly: number;
  yearly: number;
  /** The currencies of Bill Amounts that have no exchange rate, in the order of their codes. */
  missing: string[];
  /** Why nothing could be worked out: a Bill that is charged has an amount in a currency without a rate. */
  error: string | undefined;
}

/** pefigo's ExtractCompanyName: the part of the link's domain before the last, with a capital. Nothing for what isn't a link. */
export function company(link: string): string {
  let host: string;
  try {
    host = new URL(link).hostname;
  } catch {
    return "";
  }
  const name = host.split(".").at(-2) ?? "";
  return name === "" ? "" : name[0]!.toUpperCase() + name.slice(1);
}

/** The name of the public website that a link leads to, or nothing for any other link. */
export function site(link: string): string {
  const url = URL.parse(link);
  return url && /^https?:$/.test(url.protocol) && /\.[a-z][a-z0-9-]*$/.test(url.hostname) ? url.hostname : "";
}

/** The currencies that Bill Amounts are in and that have no rate to the Default Currency, as the calculations were given the rates. */
export function missingRates(h: Household): string[] {
  const { book } = h;
  const own = defaultCurrency(book);
  const bills = new Set(book.bill.map((bill) => bill.id));
  const missing = new Set<string>();
  for (const amount of book.billAmount) {
    if (amount.bill === null || !bills.has(amount.bill)) continue;
    if (amount.currency !== "" && amount.currency !== own && h.given.rates[amount.currency] === undefined) missing.add(amount.currency);
  }
  return [...missing].sort();
}

/** "EUR", "EUR and USD", "EUR, GBP and USD". */
export function listed(codes: readonly string[]): string {
  return codes.length < 2 ? codes.join("") : `${codes.slice(0, -1).join(", ")} and ${codes.at(-1)}`;
}

/** What is said of the currencies without a rate. */
export function missingSaid(missing: readonly string[], own: string): string {
  return `There is no exchange rate from ${listed(missing)} to ${own}, so bills in ${missing.length === 1 ? "it" : "them"} can’t be counted.`;
}

/** "Boat", "Boat and Road", "Boat, Chimney and Road". */
const named = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * The warning for a Bill account that has Bills by the year and doesn't pay
 * once a month: what is counted, a twelfth of the yearly amount every time it
 * pays, and that a year then doesn't come to the yearly amount. `bills` are
 * the names of the Bills it is about.
 */
export function yearlyOffSaid(off: YearlyOff, recurrence: string, bills: readonly string[]): string {
  const who = named(bills);
  const [is, its] = bills.length === 1 ? ["is", "its"] : ["are", "their"];
  const rule = `A bill by the year is charged a twelfth of its yearly amount every time its bill account pays. This one pays ${inSentence(recurrenceSaid(recurrence))}`;
  // Twelve times that aren't one in each month, such as a day that February has only in a leap year.
  if (off.times === 12) return `${rule}, which isn’t once in every month, so over a year ${who} ${is}n’t always charged ${its} yearly amount.`;
  return `${rule}, ${timesSaid(off.times)} in twelve months, so ${who} ${is} charged ${off.times} twelfths of ${its} yearly amount in them.`;
}

function stateOf(h: Household, bill: Row<"bill">, shown: BillShown | undefined): BillState {
  if (bill.disabled) return "disabled";
  if (shown && shown.end !== null && dayOf(shown.end) <= h.today) return "ended";
  if (!h.book.billAmount.some((amount) => amount.bill === bill.id)) return "empty";
  if (!shown || shown.monthly !== 0 || shown.yearly !== 0) return "active";
  // Its amounts as the plans it is shown by place them: in an Event they are days after the Event's date.
  const amounts = h.shownBy(bill.event ?? "").plans.bills.find((b) => b.id === bill.id)?.amounts ?? [];
  return amounts.length > 0 && amounts.every((amount) => amount.start > h.today) ? "later" : "idle";
}

const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1);

/** Every Bill account, in pefigo's order: by name. */
export function billList(h: Household): BillList {
  const { book } = h;
  let shown: Map<string, BillShown> | undefined;
  let order: string[] | undefined;
  let error: string | undefined;
  let worked = new Map<string, BillAccountShown>();
  let totals = { monthly: 0, yearly: 0 };
  try {
    const all = billAccounts(h);
    shown = new Map(all.flatMap((account) => account.bills.map((bill) => [bill.id, bill] as const)));
    order = all.flatMap((account) => account.bills.map((bill) => bill.id));
    worked = new Map(all.map((account) => [account.id, account]));
    totals = billTotals(h);
  } catch (err) {
    // The list goes on with the names, and says which rate it is without.
    error = (err as Error).message;
  }
  const place = new Map((order ?? [...book.bill].sort(byName).map((bill) => bill.id)).map((id, i) => [id, i]));
  const categories = new Map(book.category.map((category) => [category.id, category]));
  const events = new Map(book.event.map((event) => [event.id, event]));
  const froms = new Map(book.account.map((account) => [account.id, account.name]));
  const accounts = h.stored.billAccounts.map((account): AccountLine => {
    const off = worked.get(account.id)?.yearlyOff ?? undefined;
    const names = new Map(book.bill.map((bill) => [bill.id, bill.name || "No name"]));
    const bills = book.bill
      .filter((bill) => bill.billAccount === account.id)
      .sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0))
      .map((bill): BillLine => {
        const of = shown?.get(bill.id);
        return {
          bill,
          shown: of,
          state: stateOf(h, bill, of),
          // While nothing can be worked out, by what is stored alone.
          counted: of?.counted ?? (!account.disabled && !bill.disabled),
          category: bill.category === null ? undefined : categories.get(bill.category),
          event: bill.event === null ? undefined : events.get(bill.event),
          company: company(bill.url),
          site: site(bill.url),
          yearlyOff: off?.bills.includes(bill.id) ? yearlyOffSaid(off, account.recurrence, [names.get(bill.id)!]) : undefined,
        };
      });
    return {
      account,
      from: account.from === null ? undefined : froms.get(account.from),
      bills,
      monthly: worked.get(account.id)?.monthly ?? 0,
      yearly: worked.get(account.id)?.yearly ?? 0,
      yearlyOff: off && yearlyOffSaid(off, account.recurrence, off.bills.map((id) => names.get(id) ?? "No name")),
    };
  });
  return { accounts, ...totals, missing: missingRates(h), error };
}
