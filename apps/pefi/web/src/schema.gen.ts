// Code generated from internal/schema by `make generate`. DO NOT EDIT.
import type { Merge } from "platform/schema.ts";

export interface Types {
  economy: {
    name: string;
    currency: string;
    forecastSamples: number | null;
    forecastInterval: string;
    forecastStartDays: string;
    createdAt: number | null;
    importedAt: number | null;
  };
  accountType: {
    name: string;
    color: string;
    createdAt: number | null;
    importedAt: number | null;
  };
  category: {
    name: string;
    color: string;
    createdAt: number | null;
    importedAt: number | null;
  };
  account: {
    name: string;
    accountType: string | null;
    category: string | null;
    isk: boolean;
    upperLimit: number | null;
    payoutPattern: string;
    payoutTo: string | null;
    startup: boolean;
    taxRate: number | null;
    valuationDiscount: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  balance: {
    account: string | null;
    date: string;
    amount: string;
    importedAt: number | null;
  };
  growth: {
    account: string | null;
    model: string;
    rate: string;
    volatility: string;
    start: string;
    startOffset: number | null;
    end: string;
    endOffset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  transfer: {
    name: string;
    from: string | null;
    to: string | null;
    amountType: string;
    amount: string;
    percent: number | null;
    priority: number | null;
    recurrence: string;
    onceOffset: number | null;
    start: string;
    startOffset: number | null;
    disabled: boolean;
    noCashflow: boolean;
    category: string | null;
    event: string | null;
    createdAt: number | null;
    order: number | null;
    importedAt: number | null;
  };
  transferEnd: {
    transfer: string | null;
    date: string;
    offset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  salary: {
    name: string;
    to: string | null;
    pension: string | null;
    priority: number | null;
    recurrence: string;
    onceOffset: number | null;
    category: string | null;
    disabled: boolean;
    gross: boolean;
    kommun: string;
    forsamling: string;
    church: boolean;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  salaryAmount: {
    salary: string | null;
    amount: string;
    start: string;
    startOffset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  salaryAdjustment: {
    salary: string | null;
    start: string;
    startOffset: number | null;
    vacationDays: number | null;
    sickDays: number | null;
    sickOccasions: number | null;
    vabDays: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  partialLeave: {
    salary: string | null;
    start: string;
    startOffset: number | null;
    end: string;
    endOffset: number | null;
    sjukDays: number | null;
    lagstaDays: number | null;
    skippedDays: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  fullLeave: {
    salary: string | null;
    start: string;
    startOffset: number | null;
    end: string;
    endOffset: number | null;
    sjukDaysPerWeek: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  salaryEnd: {
    salary: string | null;
    date: string;
    offset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  billAccount: {
    name: string;
    from: string | null;
    recurrence: string;
    priority: number | null;
    disabled: boolean;
    createdAt: number | null;
    importedAt: number | null;
  };
  bill: {
    billAccount: string | null;
    name: string;
    category: string | null;
    disabled: boolean;
    notes: string;
    url: string;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  billAmount: {
    bill: string | null;
    amount: string;
    period: string;
    currency: string;
    start: string;
    startOffset: number | null;
    end: string;
    endOffset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  billEnd: {
    bill: string | null;
    date: string;
    offset: number | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  round: {
    account: string | null;
    date: string;
    offset: number | null;
    valuation: number | null;
    shares: number | null;
    investment: number | null;
    event: string | null;
    savedAt: number | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  shareChange: {
    account: string | null;
    date: string;
    offset: number | null;
    shares: number | null;
    price: number | null;
    cash: string | null;
    event: string | null;
    createdAt: number | null;
    importedAt: number | null;
  };
  option: {
    account: string | null;
    source: string | null;
    shares: number | null;
    strike: number | null;
    granted: string;
    end: string;
    createdAt: number | null;
    importedAt: number | null;
  };
  event: {
    name: string;
    date: string;
    unplanned: boolean;
    createdAt: number | null;
    importedAt: number | null;
  };
  specialDate: {
    name: string;
    date: string;
    color: string;
    createdAt: number | null;
    importedAt: number | null;
  };
  rate: {
    currency: string;
    rate: number | null;
    date: string;
  };
  yearlyParams: {
    start: string;
    inkomstbasbelopp: number | null;
    prisbasbelopp: number | null;
    schablonranta: number | null;
    iskFribelopp: number | null;
    createdAt: number | null;
    importedAt: number | null;
  };
}

export type TypeName = keyof Types;

export type RootTypeName = | "economy";

// This is how the shared code knows them.
type AppTypes = Types;
type AppRoots = Record<RootTypeName, true>;
declare module "platform/schema.ts" {
  interface Types extends AppTypes {}
  interface RootTypes extends AppRoots {}
}

/** Values of fields that were never written, or were set to null. */
export const defaults: { [T in TypeName]: Types[T] } = {
  economy: { name: "", currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "", createdAt: null, importedAt: null },
  accountType: { name: "", color: "", createdAt: null, importedAt: null },
  category: { name: "", color: "", createdAt: null, importedAt: null },
  account: { name: "", accountType: null, category: null, isk: false, upperLimit: null, payoutPattern: "", payoutTo: null, startup: false, taxRate: null, valuationDiscount: null, event: null, createdAt: null, importedAt: null },
  balance: { account: null, date: "", amount: "", importedAt: null },
  growth: { account: null, model: "", rate: "", volatility: "", start: "", startOffset: null, end: "", endOffset: null, event: null, createdAt: null, importedAt: null },
  transfer: { name: "", from: null, to: null, amountType: "", amount: "", percent: null, priority: null, recurrence: "", onceOffset: null, start: "", startOffset: null, disabled: false, noCashflow: false, category: null, event: null, createdAt: null, order: null, importedAt: null },
  transferEnd: { transfer: null, date: "", offset: null, event: null, createdAt: null, importedAt: null },
  salary: { name: "", to: null, pension: null, priority: null, recurrence: "", onceOffset: null, category: null, disabled: false, gross: false, kommun: "", forsamling: "", church: false, event: null, createdAt: null, importedAt: null },
  salaryAmount: { salary: null, amount: "", start: "", startOffset: null, event: null, createdAt: null, importedAt: null },
  salaryAdjustment: { salary: null, start: "", startOffset: null, vacationDays: null, sickDays: null, sickOccasions: null, vabDays: null, event: null, createdAt: null, importedAt: null },
  partialLeave: { salary: null, start: "", startOffset: null, end: "", endOffset: null, sjukDays: null, lagstaDays: null, skippedDays: null, event: null, createdAt: null, importedAt: null },
  fullLeave: { salary: null, start: "", startOffset: null, end: "", endOffset: null, sjukDaysPerWeek: null, event: null, createdAt: null, importedAt: null },
  salaryEnd: { salary: null, date: "", offset: null, event: null, createdAt: null, importedAt: null },
  billAccount: { name: "", from: null, recurrence: "", priority: null, disabled: false, createdAt: null, importedAt: null },
  bill: { billAccount: null, name: "", category: null, disabled: false, notes: "", url: "", event: null, createdAt: null, importedAt: null },
  billAmount: { bill: null, amount: "", period: "", currency: "", start: "", startOffset: null, end: "", endOffset: null, event: null, createdAt: null, importedAt: null },
  billEnd: { bill: null, date: "", offset: null, event: null, createdAt: null, importedAt: null },
  round: { account: null, date: "", offset: null, valuation: null, shares: null, investment: null, event: null, savedAt: null, createdAt: null, importedAt: null },
  shareChange: { account: null, date: "", offset: null, shares: null, price: null, cash: null, event: null, createdAt: null, importedAt: null },
  option: { account: null, source: null, shares: null, strike: null, granted: "", end: "", createdAt: null, importedAt: null },
  event: { name: "", date: "", unplanned: false, createdAt: null, importedAt: null },
  specialDate: { name: "", date: "", color: "", createdAt: null, importedAt: null },
  rate: { currency: "", rate: null, date: "" },
  yearlyParams: { start: "", inkomstbasbelopp: null, prisbasbelopp: null, schablonranta: null, iskFribelopp: null, createdAt: null, importedAt: null },
};

/** Longest value the server accepts, for use as an input's maxLength. */
export const maxLength = {
  economy: { name: 200, currency: 3, forecastInterval: 40, forecastStartDays: 40 },
  accountType: { name: 200, color: 7 },
  category: { name: 200, color: 7 },
  account: { name: 200, payoutPattern: 40 },
  balance: { date: 10, amount: 100 },
  growth: { model: 20, rate: 100, volatility: 100, start: 10, end: 10 },
  transfer: { name: 200, amountType: 20, amount: 100, recurrence: 40, start: 10 },
  transferEnd: { date: 10 },
  salary: { name: 200, recurrence: 40, kommun: 100, forsamling: 100 },
  salaryAmount: { amount: 100, start: 10 },
  salaryAdjustment: { start: 10 },
  partialLeave: { start: 10, end: 10 },
  fullLeave: { start: 10, end: 10 },
  salaryEnd: { date: 10 },
  billAccount: { name: 200, recurrence: 40 },
  bill: { name: 200, notes: 5000, url: 2000 },
  billAmount: { amount: 100, period: 20, currency: 3, start: 10, end: 10 },
  billEnd: { date: 10 },
  round: { date: 10 },
  shareChange: { date: 10 },
  option: { granted: 10, end: 10 },
  event: { name: 200, date: 10 },
  specialDate: { name: 200, date: 10, color: 7 },
  rate: { currency: 3, date: 10 },
  yearlyParams: { start: 10 },
} as const;

/** How two changes to a field are combined. For all others the last one wins. */
export const merging: Partial<Record<string, Partial<Record<string, Merge>>>> = {
  bill: { notes: "prose" },
};

/** Fields that are worked out from another one, and written together with it. */
export const workedOutFrom: Partial<Record<string, Partial<Record<string, string>>>> = {
};

/** Types that are lines of something, and the field that says of what. */
export const partOf: Partial<Record<string, string>> = { };
