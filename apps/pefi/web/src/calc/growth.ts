/**
 * Growth models: what a balance grows by on one day (pefigo's
 * pkg/finance/growth_model.go, without the startup shares).
 */
import type { Day } from "./day.ts";
import { expPortable } from "./engine/gomath.ts";
import { type Config, type Value, add, constant, exp, fixed, mapped, mul, pow, sub, valid } from "./uncertain.ts";

/**
 * Whether something with a start and maybe an end applies on a day: from the
 * start up to, but not on, the end. It is pefigo's only comparison of a day
 * with a start or an end.
 */
export function appliesOn(start: Day, end: Day | null | undefined, day: Day): boolean {
  return day >= start && (end == null || day < end);
}

interface Period {
  readonly start: Day;
  /** The day it no longer applies on. null for no end. */
  readonly end: Day | null;
}

/** The same rate every day: the balance times ((1 + rate) to the power of 1/365, minus 1). */
export interface FixedGrowth extends Period {
  readonly kind: "fixed";
  readonly annualRate: Value;
}

/** A day's log return is normal, with the yearly rate over 365 as its mean and the yearly volatility over the root of 365 as its spread. */
export interface LogNormalGrowth extends Period {
  readonly kind: "lognormal";
  readonly annualRate: Value;
  /** Without one, or with one that isn't valid, the volatility is 0. */
  readonly annualVolatility?: Value;
}

export type GrowthModel = FixedGrowth | LogNormalGrowth;

/** An account's growth models in the order pefigo keeps them: by start, and those of one start in the order given. */
export function byStart<T extends Period>(models: readonly T[]): T[] {
  return [...models].sort((a, b) => a.start - b.start);
}

/**
 * The model that applies on a day, of models in byStart's order: the one that
 * starts last among those the day is in, and of two with one start the one
 * given last.
 */
export function activeOn<T extends Period>(sorted: readonly T[], day: Day): T | undefined {
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (appliesOn(sorted[i]!.start, sorted[i]!.end, day)) return sorted[i];
  }
  return undefined;
}

const ONE = fixed(1);
const DAY_OF_YEAR = fixed(1 / 365);

/** FixedGrowth.Apply: what total grows by in a day. */
export function fixedGrowthOfDay(config: Config, annualRate: Value, total: Value): Value {
  if (annualRate.kind !== "fixed") {
    const factor = pow(config, add(config, annualRate, ONE), DAY_OF_YEAR);
    return mul(config, total, sub(config, factor, ONE));
  }
  // A fixed rate's share of a day is the same number every day, and the power is slow: it is kept.
  let share = dailyShares.get(annualRate);
  if (share === undefined) {
    share = sub(config, pow(config, add(config, annualRate, ONE), DAY_OF_YEAR), ONE);
    dailyShares.set(annualRate, share);
  }
  return mul(config, total, share);
}

const dailyShares = new WeakMap<Value, Value>();

/** LogNormalGrowth.Apply: what total grows by in a day. It is a list of samples even when nothing is uncertain. */
export function logNormalGrowthOfDay(config: Config, annualRate: Value, annualVolatility: Value | undefined, total: Value): Value {
  const dailyMu = mul(config, annualRate, DAY_OF_YEAR);
  const dailySigma = annualVolatility !== undefined && valid(annualVolatility) ? mul(config, annualVolatility, fixed(1 / Math.sqrt(365))) : fixed(0);
  const still = !config.literal && constant(dailySigma) === 0;
  if (config.picked === true && !still) {
    const growth = pickedGrowth(config, dailyMu, dailySigma);
    if (growth !== undefined) return mul(config, total, growth);
  }
  const logReturn = still
    ? // Without volatility pefigo still draws the normal number, and multiplies it by 0.
      mapped([dailyMu], (s) => 0 + s.sample(dailyMu))
    : mapped([dailyMu, dailySigma, DRAWS], (s) => {
        const mu = s.sample(dailyMu);
        const sigma = s.sample(dailySigma);
        return s.random.normal() * sigma + mu;
      });
  return mul(config, total, sub(config, exp(logReturn), ONE));
}

/**
 * e to the power of a day's log return, minus 1, for every sample: what the
 * mapped value below gives when samples are picked from lists, with the same
 * picks and draws in the same order, in one loop. undefined when mu or sigma
 * is neither a number nor a list.
 */
function pickedGrowth(config: Config, dailyMu: Value, dailySigma: Value): Value | undefined {
  const mus = dailyMu.kind === "empirical" && dailyMu.samples.length > 0 ? dailyMu.samples : undefined;
  const sigmas = dailySigma.kind === "empirical" && dailySigma.samples.length > 0 ? dailySigma.samples : undefined;
  if ((mus === undefined && dailyMu.kind !== "fixed") || (sigmas === undefined && dailySigma.kind !== "fixed")) return undefined;
  let mu = dailyMu.kind === "fixed" ? dailyMu.value : 0;
  let sigma = dailySigma.kind === "fixed" ? dailySigma.value : 0;
  const random = config.random;
  const samples = new Float64Array(config.samples);
  for (let i = 0; i < samples.length; i++) {
    if (mus !== undefined) mu = mus[random.below(mus.length)]!;
    if (sigmas !== undefined) sigma = sigmas[random.below(sigmas.length)]!;
    samples[i] = expPortable(random.normal() * sigma + mu) - 1;
  }
  return { kind: "empirical", samples };
}

// A source that is never constant, for a mapped value that draws random numbers itself.
const DRAWS: Value = { kind: "normal", mean: 0, stddev: 1 };

/** GrowthCombined.Apply: the growth of the day by the model that applies, or a fixed 0 without one. */
export function growthOfDay(config: Config, sorted: readonly GrowthModel[], day: Day, total: Value): Value {
  const model = activeOn(sorted, day);
  if (model === undefined) return fixed(0);
  return model.kind === "fixed" ? fixedGrowthOfDay(config, model.annualRate, total) : logNormalGrowthOfDay(config, model.annualRate, model.annualVolatility, total);
}
