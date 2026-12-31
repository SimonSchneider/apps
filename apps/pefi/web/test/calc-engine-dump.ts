// Reads forecasts dumped from pefigo: what its loadForecast handed to
// finance.RunForecast, and the points that came out. testdata/reference/engine/README.md
// says how they were made.
import { readFileSync } from "node:fs";
import { dayOf } from "../src/calc/day.ts";
import type { AccountInput, ForecastInput, GrowthInput, TransferInput } from "../src/calc/engine/types.ts";
import type { GrowthModel } from "../src/calc/growth.ts";
import * as u from "../src/calc/uncertain.ts";
import type { Value } from "../src/calc/uncertain.ts";
import { PEFIGO } from "../src/calc/ways.ts";

export interface Dumped {
  readonly case: string;
  readonly forecast: string;
  readonly samples: number;
  readonly seed: number;
  readonly input: ForecastInput;
  readonly expect: { readonly days: readonly string[]; readonly accounts: readonly { readonly id: string; readonly balances: readonly number[]; readonly lower?: readonly number[]; readonly upper?: readonly number[] }[] };
}

/** A value as dumped: pefigo's own text for it, or the one number a mapped value gives in every sample. */
type DumpedValue = { text?: string; constant?: number; unknown?: boolean } | null | undefined;

function value(v: DumpedValue): Value | undefined {
  if (v == null) return undefined;
  if (v.text !== undefined) return u.decode(v.text);
  if (v.constant !== undefined) {
    const constant = v.constant;
    // Mapped in pefigo, so mapped here: arithmetic on it gives a list of samples, not a fixed value.
    return u.mapped([], () => constant);
  }
  throw new Error("a mapped value of uncertain parts can't be dumped");
}

const must = (v: DumpedValue): Value => {
  const got = value(v);
  if (got === undefined) throw new Error("a value is missing");
  return got;
};

const num = (n: number | string): number => (typeof n === "number" ? n : n === "NaN" ? NaN : n === "Infinity" ? Infinity : n === "-Infinity" ? -Infinity : Number(n));
const end = (day: string | null): number | null => (day === null ? null : dayOf(day));

/* eslint-disable @typescript-eslint/no-explicit-any */
function growth(g: any): GrowthInput | undefined {
  if (g == null) return undefined;
  if (g.kind === "models") {
    return {
      kind: "models",
      models: g.models.map((m: any): GrowthModel => (m.kind === "fixed" ? { kind: "fixed", start: dayOf(m.start), end: end(m.end), annualRate: must(m.annualRate) } : { kind: "lognormal", start: dayOf(m.start), end: end(m.end), annualRate: must(m.annualRate), annualVolatility: value(m.annualVolatility) })),
    };
  }
  return {
    kind: "startup",
    totalShares: must(g.totalShares),
    ownedShares: must(g.ownedShares),
    valuation: must(g.valuation),
    taxRate: must(g.taxRate),
    discountFactor: must(g.discountFactor),
    purchasePricePerShare: must(g.purchasePricePerShare),
    rounds: g.rounds.map((r: any) => ({ day: dayOf(r.day), preMoneyValuation: must(r.preMoneyValuation), preMoneyShares: must(r.preMoneyShares), investment: must(r.investment) })),
    shareChanges: g.shareChanges.map((c: any) => ({ day: dayOf(c.day), deltaShares: must(c.deltaShares), totalPrice: must(c.totalPrice), cashAccountId: c.cashAccountId })),
    options: g.options.map((o: any) => ({ day: dayOf(o.day), strikePricePerShare: must(o.strikePricePerShare), numShares: must(o.numShares), sourceAccountId: o.sourceAccountId })),
  };
}

function account(a: any): AccountInput {
  return {
    id: a.id,
    snapshots: a.snapshots.map((s: any) => ({ day: dayOf(s.day), balance: must(s.balance) })),
    upperLimit: value(a.upperLimit),
    growth: growth(a.growth),
    cashFlow: a.cashFlow ?? undefined,
    tax: a.isk == null ? undefined : { kind: "isk", params: a.isk.map((p: any) => ({ from: dayOf(p.from), schablonRanta: num(p.schablonRanta), fribelopp: num(p.fribelopp) })) },
  };
}

function transfer(t: any): TransferInput {
  return {
    id: t.id,
    fromAccountId: t.fromAccountId,
    toAccountId: t.toAccountId,
    amount: t.amount.kind === "fixed" ? { kind: "fixed", amount: must(t.amount.amount) } : { kind: "percent", percent: num(t.amount.percent) },
    priority: Number(t.priority),
    recurrence: t.recurrence,
    from: dayOf(t.from),
    to: end(t.to),
    enabled: t.enabled,
  };
}

/** Every forecast of a dump file, one to a line. */
export function readDump(path: string | URL): Dumped[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const d = JSON.parse(line);
      // pefigo ran these, so they are asked pefigo's way.
      const input: ForecastInput = { start: dayOf(d.input.start), end: dayOf(d.input.end), interval: d.input.interval, accounts: d.input.accounts.map(account), transfers: d.input.transfers.map(transfer), ways: PEFIGO };
      return {
        case: d.case,
        forecast: d.forecast,
        samples: d.samples,
        seed: d.seed ?? 0,
        input,
        expect: { days: d.expect.days, accounts: d.expect.accounts.map((a: any) => ({ id: a.id, balances: a.balances.map(num), lower: a.lower?.map(num), upper: a.upper?.map(num) })) },
      };
    });
}
