// Works out each part of a case's expect with pefi's functions, and writes it
// the way pefigo's recorder does: its names, its IDs, "" where pefi has null.
import { dateOf } from "../src/calc/day.ts";
import type { Mode } from "../src/calc/engine/types.ts";
import * as plans from "../src/calc/plans/index.ts";
import type { Household } from "../src/calc/plans/household.ts";
import { type Case, type RecordedForecast, day, pefiId, pefiTemplateId, withOldIds } from "./calc-cases-read.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const orEmpty = (id: string | null): string => id ?? "";
const state = { active: "Active", inactive: "Inactive", disabled: "Disabled" } as const;

function source(s: plans.SourceShown | null): Json {
  return s === null ? null : { type: s.type, entity_id: orEmpty(s.id), label: s.label, bill_account_id: orEmpty(s.billAccount), bill_account_name: s.billAccountName };
}

function template(t: plans.TemplateShown): Json {
  return {
    id: t.id,
    name: t.name,
    from_account_id: orEmpty(t.from),
    to_account_id: orEmpty(t.to),
    amount_type: t.amountType,
    amount_fixed: t.amountFixed,
    amount_percent: t.percent,
    priority: t.priority,
    recurrence: t.recurrence,
    start_date: t.start,
    end_date: t.end,
    enabled: t.enabled,
    budget_category_id: t.category,
    event_id: orEmpty(t.event),
    source: source(t.source),
  };
}

function row(r: plans.RowShown): Json {
  const out = { ...template(r), amount: r.amount, state: state[r.state] };
  return r.members.length === 0 ? out : { ...out, members: r.members.map(row) };
}

function netWorth(n: plans.NetWorth): Json {
  return { total: n.total, assets: n.assets, liabilities: n.liabilities };
}

function calculator(h: Household, date: string, entered: Record<string, number> | undefined, withTransfers: boolean): Json {
  const amounts = entered === undefined ? undefined : Object.fromEntries(Object.entries(entered).map(([id, amount]) => [pefiTemplateId(id), amount]));
  const c = plans.transferCalculator(h, day(date), amounts);
  return { day: c.day, charged: c.charged, needs_amount: c.needsAmount, ready: c.ready, incomplete: c.incomplete, transfers: withTransfers ? c.moves.map((m) => ({ from_account_id: m.from, to_account_id: m.to, amount: m.amount })) : null };
}

function cashflows(h: Household, groupBy: "account" | "accountType"): Json {
  const c = plans.cashflows(h, groupBy);
  return { nodes: c.nodes.map((n) => ({ name: n.name, label: n.label, color: n.color })), links: c.links };
}

/** The parameters of a recorded forecast. */
export function forecastParams(recorded: RecordedForecast, mode: Mode): plans.ForecastParams {
  const events = recorded.placements === undefined ? undefined : Object.fromEntries(Object.entries(recorded.placements).map(([id, p]) => [pefiId(id), p.left_out ? null : p.date!]));
  return { duration: recorded.duration_days, interval: recorded.interval, samples: recorded.samples, groupBy: recorded.group_by as plans.GroupBy, quantiles: [], events, mode };
}

/** A forecast as the recorder writes it: where its chart ends, the days with a point, and every account's mean on them. */
export function forecast(h: Household, recorded: RecordedForecast, mode: Mode): Json {
  const prepared = plans.prepareForecast(h, forecastParams(recorded, mode));
  const run = plans.runOf(prepared);
  while (!run.done) run.step(Infinity);
  const result = run.result();
  return { max: prepared.setup.max, days: result.days.map(dateOf), accounts: result.series.map((s) => ({ id: s.id, balances: [...s.mean] })) };
}

/** Every part of expect outside the forecasts, by its name there. Each works the part out, or throws where pefi can't. */
export const parts: Record<string, (h: Household, c: Case) => Json> = {
  forecast_start: (h) => plans.forecastStart(h),
  // Only that there is an error is compared: pefi's words are its own.
  forecast_error: (h) => (plans.forecastError(h) === null ? undefined : "an error"),
  baseline: (h) => {
    const b = plans.baseline(h);
    return { events: b.events, left_out_events: b.leftOutEvents, left_out_accounts: b.leftOutAccounts };
  },
  accounts: (h) =>
    plans.accounts(h).map((a) => ({
      id: a.id,
      name: a.name,
      in_baseline: a.inBaseline,
      current_balance: a.balance,
      current_balance_date: a.balanceDate,
      growth_model_id: a.growthId,
      annual_rate: a.annualRate,
      starting_balance: a.startingBalance,
    })),
  net_worth: (h) => netWorth(plans.netWorth(h)),
  startup_shares: (h) => {
    // The recorder takes the history from the Baseline's forecast, and has none when that can't be loaded. A history without points is none either.
    const loads = plans.forecastError(h) === null;
    return plans.startupShares(h).map((s) => {
      const history = loads ? plans.startupSharesHistory(h, s.accountId) : [];
      return { account_id: s.accountId, shares_owned: s.sharesOwned, total_shares: s.totalShares, avg_purchase_price_per_share: s.avgPurchasePricePerShare, balance: s.balance, history: history.length === 0 ? null : history };
    });
  },
  schedule: (h) => {
    const t = plans.transferTemplates(h);
    return {
      rows: t.rows.map(row),
      monthly: t.monthly,
      monthly_income: t.monthlyIncome,
      monthly_expenses: t.monthlyExpenses,
      left_out: t.leftOut.map((l) => ({ ...template(l), reason: l.reason })),
      unavailable: t.unavailable.map((u) => ({ name: u.name, event_id: orEmpty(u.event), source: source(u.source), reason: u.reason === "" ? "" : "an error" })),
    };
  },
  salaries: (h) =>
    plans.salaries(h).map((s) => {
      const out: Json = {
        id: s.id,
        name: s.name,
        in_baseline: s.inBaseline,
        is_gross: s.gross,
        current_amount: s.currentAmount,
        end: s.end,
        segments:
          s.segments?.map((g) => ({
            start_date: g.start,
            end_date: g.end,
            net_salary: g.netSalary,
            pension_contribution: g.pensionContribution,
            breakdown: {
              gross_monthly: g.breakdown.grossMonthly,
              vacation_supplement: g.breakdown.vacationSupplement,
              sick_pay_deduction: g.breakdown.sickPayDeduction,
              vab_deduction: g.breakdown.vabDeduction,
              partial_parental_deduction: g.breakdown.partialParentalDeduction,
              adjusted_gross: g.breakdown.adjustedGross,
              tax: g.breakdown.tax,
              net_monthly: g.breakdown.netMonthly,
              is_full_parental_leave: g.breakdown.isFullParentalLeave,
              fk_sjuk_compensation: g.breakdown.fkSjukCompensation,
              pension_contribution: g.breakdown.pensionContribution,
            },
          })) ?? null,
        current_segment: s.currentSegment,
      };
      if (s.segmentsError !== null) out.segments_error = "an error";
      return out;
    }),
  bills: (h) =>
    plans.billAccounts(h).map((a) => ({
      id: a.id,
      name: a.name,
      bills: a.bills.map((b) => {
        const out: Json = { id: b.id, name: b.name, in_baseline: b.inBaseline, current_period: b.currentPeriod, monthly: b.monthly, yearly: b.yearly };
        if (b.chargeError !== null) out.charge_error = "an error";
        return out;
      }),
    })),
  dashboard: (h) => {
    const d = plans.dashboard(h);
    return {
      net_worth: netWorth(d.netWorth),
      account_type_groups: d.accountTypeGroups.map((g) => ({ account_type_id: g.accountTypeId, total_balance: g.totalBalance, account_ids: g.accountIds })),
      account_chart: d.accountTypeGroups.filter((g) => g.totalBalance !== 0).map((g) => ({ name: g.name, color: g.color, accounts: g.chart })),
      balance_history_chart: { dates: d.balanceHistoryChart.dates, series: d.balanceHistoryChart.series.map((s) => ({ name: s.name, color: s.color, data: s.data })) },
      has_special_dates: d.hasSpecialDates,
    };
  },
  balance_history: (h) => {
    const b = plans.balanceHistory(h);
    return { by_account_type: b.byAccountType, total: b.total };
  },
  budget: (h) => {
    const b = plans.budget(h);
    return {
      categories: b.categories.map((c) => ({ category_id: c.categoryId, name: c.name, color: c.color, total: c.total, chart_value: c.chartValue, items: c.items.map((i) => ({ name: i.name, amount: i.amount, source: i.source, chart_value: i.chartValue })) })),
      grand_total: b.grandTotal,
    };
  },
  transfer_calculator: (h, c) => calculator(h, c.today, undefined, !c.uncertain),
  transfer_calculator_entered: (h, c) => calculator(h, c.today, c.given.transfer_amounts, !c.uncertain),
  "cashflows.by_account": (h) => cashflows(h, "account"),
  "cashflows.by_account_type": (h) => cashflows(h, "accountType"),
};

/** The Transfer Calculator on one of the case's other days. */
export function calculatorDay(h: Household, c: Case, index: number): Json {
  const asked = c.given.transfer_days![index]!;
  return calculator(h, asked.day, asked.amounts, true);
}

/** A part as pefigo's recorder has it: every ID pefigo's own. */
export const recorded = withOldIds;
