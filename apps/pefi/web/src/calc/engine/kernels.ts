/**
 * A day's growth for all the futures of a chunk at once: the numbers that
 * growth.ts gives when futures are followed, to the last digit, with the same
 * random numbers in the same order, but in one pass and without a new list
 * for every step. It is where a forecast spends its time.
 */
import type { GrowthModel } from "../growth.ts";
import { type Config, type Value, powOf } from "../uncertain.ts";
import { expPortable, exp as goExp, log } from "./gomath.ts";

const DAY_OF_YEAR = 1 / 365;
const ROOT_DAY_OF_YEAR = 1 / Math.sqrt(365);

/** The number a value is in every future, when it is one that arithmetic keeps as a number. */
function same(v: Value): number | undefined {
  return v.kind === "fixed" || v.kind === "repeated" ? v.value : undefined;
}

export class Kernels {
  private readonly config: Config;
  private readonly n: number;
  private readonly total: Float64Array;
  private readonly mu: Float64Array;
  private readonly sigma: Float64Array;
  /** What a balance grows by in a day, for the models where that is one number. */
  private readonly rates = new Map<GrowthModel, number>();

  constructor(config: Config) {
    this.config = config;
    this.n = config.samples;
    this.total = new Float64Array(this.n);
    this.mu = new Float64Array(this.n);
    this.sigma = new Float64Array(this.n);
  }

  /** Fills list with a number of every future drawn from a uniform or normal value, times scale. false for any other value. */
  private draw(v: Value, scale: number, list: Float64Array): boolean {
    const random = this.config.random;
    const n = this.n;
    if (v.kind === "normal") {
      const { mean, stddev } = v;
      for (let i = 0; i < n; i++) list[i] = (random.normal() * stddev + mean) * scale;
      return true;
    }
    if (v.kind === "uniform") {
      const { min, max } = v;
      for (let i = 0; i < n; i++) list[i] = (min + random.float() * (max - min)) * scale;
      return true;
    }
    return false;
  }

  /**
   * The accrued growth after one more day of model, written to out: for every
   * future, accrued + (balance + accrued) times what the model grows by. out
   * may be the list accrued has.
   *
   * It answers false, having drawn nothing and written nothing, when it has
   * no fast way: then growth.ts does it.
   */
  accrue(model: GrowthModel, balance: Value, accrued: Value, out: Float64Array): boolean {
    const n = this.n;
    const bs = balance.kind === "empirical" ? balance.samples : undefined;
    const as = accrued.kind === "empirical" ? accrued.samples : undefined;
    const b = same(balance);
    const a = same(accrued);
    if ((bs === undefined && b === undefined) || (as === undefined && a === undefined)) return false;
    if ((bs !== undefined && bs.length !== n) || (as !== undefined && as.length !== n) || out.length !== n) return false;
    const spread = bs !== undefined || as !== undefined;

    // What the model grows by: one number, or a number for every future in this.mu.
    let rate: number | undefined;
    if (model.kind === "fixed") {
      const annual = model.annualRate;
      if (annual.kind === "fixed") {
        if (!spread) return false;
        rate = this.rates.get(model);
        if (rate === undefined) this.rates.set(model, (rate = powOf(annual.value + 1, DAY_OF_YEAR) - 1));
      } else if (this.draw(annual, 1, this.mu)) {
        const rates = this.mu;
        for (let i = 0; i < n; i++) rates[i] = powOf(rates[i]! + 1, DAY_OF_YEAR) - 1;
      } else {
        return false;
      }
    } else {
      const annual = model.annualRate;
      const volatility = model.annualVolatility;
      if (annual.kind !== "fixed" && annual.kind !== "uniform" && annual.kind !== "normal") return false;
      // As pefigo's Valid: without a volatility, or with one that isn't valid, it is 0.
      const volatile = volatility !== undefined && (volatility.kind === "fixed" || (volatility.kind === "uniform" && volatility.min < volatility.max) || (volatility.kind === "normal" && volatility.stddev > 0));
      if (volatility !== undefined && !volatile && (volatility.kind === "empirical" || volatility.kind === "repeated" || volatility.kind === "mapped")) return false;
      const sigma = !volatile ? 0 : volatility.kind === "fixed" ? volatility.value * ROOT_DAY_OF_YEAR : undefined;
      if (annual.kind === "fixed" && sigma === 0) {
        if (!spread) return false;
        rate = this.rates.get(model);
        // One number for all futures is worked out as pefigo's processor does.
        if (rate === undefined) this.rates.set(model, (rate = goExp(0 + annual.value * DAY_OF_YEAR) - 1));
      } else {
        // The random numbers in the order growth.ts draws them: every future's rate, then every future's volatility, then every future's day.
        const mu = annual.kind === "fixed" ? annual.value * DAY_OF_YEAR : undefined;
        const mus = this.mu;
        const sigmas = this.sigma;
        if (mu === undefined) this.draw(annual, DAY_OF_YEAR, mus);
        if (sigma === undefined) this.draw(volatility!, ROOT_DAY_OF_YEAR, sigmas);
        const random = this.config.random;
        if (sigma === 0) for (let i = 0; i < n; i++) mus[i] = expPortable(0 + mus[i]!) - 1;
        else if (mu !== undefined && sigma !== undefined) for (let i = 0; i < n; i++) mus[i] = expPortable(random.normal() * sigma + mu) - 1;
        else if (mu !== undefined) for (let i = 0; i < n; i++) mus[i] = expPortable(random.normal() * sigmas[i]! + mu) - 1;
        else if (sigma !== undefined) for (let i = 0; i < n; i++) mus[i] = expPortable(random.normal() * sigma + mus[i]!) - 1;
        else for (let i = 0; i < n; i++) mus[i] = expPortable(random.normal() * sigmas[i]! + mus[i]!) - 1;
      }
    }

    this.write(bs, as, b, a, rate, out);
    return true;
  }

  /** out = accrued + (balance + accrued) times rate, or times this.mu's number for each future without one rate. */
  private write(bs: Float64Array | undefined, as: Float64Array | undefined, b: number | undefined, a: number | undefined, rate: number | undefined, out: Float64Array): void {
    const n = this.n;
    const total = this.total;
    if (bs !== undefined && as !== undefined) for (let i = 0; i < n; i++) total[i] = bs[i]! + as[i]!;
    else if (bs !== undefined) for (let i = 0; i < n; i++) total[i] = bs[i]! + a!;
    else if (as !== undefined) for (let i = 0; i < n; i++) total[i] = b! + as[i]!;
    else total.fill(b! + a!);

    const rates = this.mu;
    if (as !== undefined) {
      if (rate !== undefined) for (let i = 0; i < n; i++) out[i] = as[i]! + total[i]! * rate;
      else for (let i = 0; i < n; i++) out[i] = as[i]! + total[i]! * rates[i]!;
    } else if (rate !== undefined) {
      for (let i = 0; i < n; i++) out[i] = a! + total[i]! * rate;
    } else {
      for (let i = 0; i < n; i++) out[i] = a! + total[i]! * rates[i]!;
    }
  }

  /**
   * Whether several days of model can be worked out at once for this balance
   * and accrued growth (see leap). Not for numbers that are the same in every
   * future and grow by a known rate: those are pefigo's own, day by day.
   */
  leaps(model: GrowthModel, balance: Value, accrued: Value): boolean {
    const n = this.n;
    const lists = (v: Value) => v.kind === "empirical" && v.samples.length === n;
    if (!(lists(balance) || same(balance) !== undefined) || !(lists(accrued) || same(accrued) !== undefined)) return false;
    const spread = balance.kind === "empirical" || accrued.kind === "empirical";
    const annual = model.annualRate;
    if (model.kind === "fixed") return annual.kind === "fixed" && spread;
    const volatility = model.annualVolatility;
    if (annual.kind !== "fixed" && annual.kind !== "normal") return false;
    const still = volatility === undefined || (volatility.kind === "fixed" && volatility.value * ROOT_DAY_OF_YEAR === 0) || (volatility.kind === "uniform" && !(volatility.min < volatility.max)) || (volatility.kind === "normal" && !(volatility.stddev > 0));
    if (still) return annual.kind === "normal" || spread;
    return volatility.kind === "fixed" || volatility.kind === "normal";
  }

  /**
   * accrue for `days` days at once, when nothing else touches the account on
   * them and leaps says it can be done. Each future gets the growth of all the
   * days from one draw of what the days' draws add up to, so the futures are
   * as likely as when every day is drawn, but not the same ones.
   *
   * A day's log return is mu + sigma z, with a new mu, sigma and z every day.
   * Over n days the mus add up to a normal number. Given the sigmas, the
   * sigma z add up to a normal number with the variance sum(sigma^2), and for
   * normal sigmas, v + w e, that sum is ((sqrt(n) v + w E)^2 + w^2 S) with E
   * normal and S chi-squared with n - 1 degrees of freedom.
   */
  leap(model: GrowthModel, balance: Value, accrued: Value, out: Float64Array, days: number): void {
    const n = this.n;
    const bs = balance.kind === "empirical" ? balance.samples : undefined;
    const as = accrued.kind === "empirical" ? accrued.samples : undefined;
    const random = this.config.random;
    let rate: number | undefined;
    if (model.kind === "fixed") {
      const daily = powOf((model.annualRate as { value: number }).value + 1, DAY_OF_YEAR);
      let factor = 1;
      for (let i = 0; i < days; i++) factor *= daily;
      rate = factor - 1;
    } else {
      const annual = model.annualRate;
      const volatility = model.annualVolatility;
      const mean = (annual.kind === "normal" ? annual.mean : (annual as { value: number }).value) * DAY_OF_YEAR * days;
      const muDeviation = annual.kind === "normal" ? annual.stddev * DAY_OF_YEAR : 0;
      const muVariance = muDeviation * muDeviation * days;
      const rates = this.mu;
      if (volatility?.kind === "normal" && volatility.stddev > 0) {
        const v = volatility.mean * ROOT_DAY_OF_YEAR * Math.sqrt(days);
        const w = volatility.stddev * ROOT_DAY_OF_YEAR;
        for (let i = 0; i < n; i++) {
          const along = v + w * random.normal();
          const variance = along * along + w * w * this.chiSquared(days - 1);
          rates[i] = expPortable(mean + Math.sqrt(muVariance + variance) * random.normal()) - 1;
        }
      } else {
        const sigma = volatility?.kind === "fixed" ? volatility.value * ROOT_DAY_OF_YEAR : 0;
        const deviation = Math.sqrt(muVariance + sigma * sigma * days);
        if (deviation === 0) rate = expPortable(mean) - 1;
        else for (let i = 0; i < n; i++) rates[i] = expPortable(mean + deviation * random.normal()) - 1;
      }
    }
    this.write(bs, as, same(balance), same(accrued), rate, out);
  }

  /** A chi-squared number with a whole number of degrees of freedom, at least 1: twice a gamma number, by Marsaglia and Tsang's method. */
  private chiSquared(degrees: number): number {
    const random = this.config.random;
    if (degrees === 1) {
      const z = random.normal();
      return z * z;
    }
    const d = degrees / 2 - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = random.normal();
      let v = 1 + c * x;
      if (v <= 0) continue;
      v = v * v * v;
      const u = random.float();
      const square = x * x;
      // Nearly always decided without a logarithm.
      if (u < 1 - 0.0331 * square * square) return 2 * d * v;
      if (log(u) < 0.5 * square + d * (1 - v + log(v))) return 2 * d * v;
    }
  }
}
