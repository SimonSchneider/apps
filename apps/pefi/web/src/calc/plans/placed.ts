/**
 * What placing the Events gives: the stored entries as the plans have them,
 * each with its days worked out (pefigo's placedPlans and what it holds).
 */
import type { Day } from "../day.ts";
import type { Value } from "../uncertain.ts";
import type { Template } from "./template.ts";

/** Where Events are placed, by their IDs: at a day, or null for left out. An Event that isn't here is as the Baseline has it. */
export type Placements = Readonly<Record<string, Day | null>>;

export interface PlacedEvent {
  readonly id: string;
  readonly name: string;
  /** The day it is placed at. */
  readonly day: Day;
  readonly planned: boolean;
}

export interface PlanAccount {
  readonly id: string;
  readonly name: string;
  readonly upperLimit: number | null;
  /** "" for none. */
  readonly payoutPattern: string;
  readonly payoutTo: string;
  /** "" for Uncategorized. */
  readonly typeId: string;
  readonly categoryId: string | null;
  readonly isk: boolean;
  readonly eventId: string;
}

export interface PlanGrowth {
  readonly id: string;
  readonly accountId: string;
  /** "fixed" or "lognormal". */
  readonly type: string;
  readonly rate: Value;
  readonly volatility: Value;
  readonly start: Day;
  readonly end: Day | null;
  readonly eventId: string;
}

/** A day something may end on. */
export interface End {
  readonly id: string;
  readonly day: Day;
  readonly eventId: string;
}

export interface SalaryAmount {
  readonly id: string;
  readonly value: Value;
  readonly start: Day;
  readonly eventId: string;
}

export interface SalaryAdjustment {
  readonly id: string;
  readonly from: Day;
  readonly vacationDays: number;
  readonly sickDays: number;
  readonly sickOccasions: number;
  readonly vabDays: number;
  readonly eventId: string;
}

export interface PartialLeave {
  readonly id: string;
  readonly start: Day;
  readonly end: Day;
  readonly sjukDays: number;
  readonly lagstaDays: number;
  readonly skippedDays: number;
  readonly eventId: string;
}

export interface FullLeave {
  readonly id: string;
  readonly start: Day;
  readonly end: Day;
  readonly sjukDaysPerWeek: number;
  readonly eventId: string;
}

/** A Salary with the parts whose Events are placed, each kind by day and ID. */
export interface PlanSalary {
  readonly id: string;
  readonly name: string;
  readonly to: string;
  readonly pension: string;
  readonly priority: number;
  readonly recurrence: string;
  readonly categoryId: string | null;
  readonly enabled: boolean;
  readonly kommun: string;
  readonly forsamling: string;
  readonly church: boolean;
  readonly gross: boolean;
  readonly eventId: string;
  readonly amounts: SalaryAmount[];
  readonly adjustments: SalaryAdjustment[];
  readonly partialLeaves: PartialLeave[];
  readonly fullLeaves: FullLeave[];
  readonly ends: End[];
}

export interface BillAmount {
  readonly id: string;
  readonly value: Value;
  /** "monthly" or "yearly". */
  readonly period: string;
  /** "" for the Default Currency. */
  readonly currency: string;
  readonly start: Day;
  readonly end: Day | null;
  readonly eventId: string;
  /** What one of its currency costs in the Default Currency. 0 until it is converted, and for the Default Currency. */
  readonly rate: number;
}

export interface PlanBill {
  readonly id: string;
  readonly billAccountId: string;
  readonly name: string;
  readonly categoryId: string | null;
  readonly enabled: boolean;
  readonly eventId: string;
  readonly amounts: BillAmount[];
  readonly ends: End[];
}

export interface Round {
  readonly id: string;
  readonly day: Day;
  readonly valuation: number;
  readonly shares: number;
  readonly investment: number;
  readonly savedAt: number;
}

export interface ShareChange {
  readonly id: string;
  readonly day: Day;
  /** When it was made. Of several on one day, the one made first applies first. */
  readonly madeAt: number;
  readonly shares: number;
  readonly price: number;
  /** "" for none. */
  readonly cashId: string;
}

export interface ShareOption {
  readonly id: string;
  readonly sourceId: string;
  readonly shares: number;
  readonly strike: number;
  readonly end: Day;
}

/** A Startup Share account with its rounds by day and the time they were saved, its share changes in the order they apply (compareChanges), and its options. */
export interface Startup {
  readonly accountId: string;
  readonly taxRate: number;
  readonly discount: number;
  readonly rounds: Round[];
  readonly changes: ShareChange[];
  readonly options: ShareOption[];
}

/** pefigo's plans: what the plans for the future hold with the Events placed. */
export interface Plans {
  /** The placed Events, at the days they are placed at. */
  readonly events: PlacedEvent[];
  /** By name and ID. */
  readonly accounts: PlanAccount[];
  readonly growths: PlanGrowth[];
  readonly templates: Template[];
  /** The stored Transfer Templates that are left out, each at its Event's own date. */
  readonly leftOutTemplates: Template[];
  readonly leftOutAccounts: Set<string>;
  readonly salaries: PlanSalary[];
  readonly bills: PlanBill[];
  /** The IDs of every Startup Share account, placed or not. */
  readonly startupAccounts: Set<string>;
  /** The placed Startup Share accounts, by account ID. */
  readonly startups: Map<string, Startup>;
}
