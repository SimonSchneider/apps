/**
 * A forecast of some futures, day by day: pefigo's finance.RunForecast. Each
 * day charges its transfers, then applies growth, moves the money the growth
 * models move, and applies interest and tax. On every reported day the sink
 * gets every account's balance.
 *
 * The same code runs both ways of sampling. What differs is the Config that
 * draws the samples, and that a future keeps one number for a transfer's
 * amount where pefigo draws it again for each side.
 */
import type { Day } from "../day.ts";
import { type GrowthModel, activeOn, byStart, fixedGrowthOfDay, logNormalGrowthOfDay } from "../growth.ts";
import { IskTax, iskParamsOn } from "../isk.ts";
import { type Config, type Value, add, constant, fixed, isZero, mapped, mean, sub, valid } from "../uncertain.ts";
import { type Ways, waysOf } from "../ways.ts";
import { Kernels } from "./kernels.ts";
import { drawn } from "./paths.ts";
import type { Plan } from "./plan.ts";
import { type OtherAccounts, StartupGrowth } from "./startup.ts";
import type { AccountInput, Mode, SnapshotInput, TaxModel, TransferInput } from "./types.ts";

const ZERO = fixed(0);

/** An account while the forecast runs: pefigo's ModeledEntity. */
export interface Account {
  readonly input: AccountInput;
  balance: Value;
  /** Growth that isn't in the balance yet. undefined until the account first grows. */
  accrued: Value | undefined;
  /** What transfers paid in today. */
  dayDeposits: Value;
  readonly models: readonly GrowthModel[] | undefined;
  readonly startup: StartupGrowth | undefined;
  readonly tax: TaxModel | undefined;
  /** The balance's list of samples, while it is the account's alone to write over: nothing outside the chunk has been given it. */
  own: Float64Array | undefined;
  /** A list for the accrued growth, the account's alone. */
  spare: Float64Array | undefined;
  /** How many days of growth are not in the balance or the accrued growth yet: the days since its balance last had to be up to date. */
  pending: number;
}

/** Money a growth model moves into an account on a day, or out of it. */
interface Move {
  readonly account: Account;
  readonly amount: Value;
  readonly out: boolean;
}

export interface Sink {
  /** The balances of a reported day, in the order of the input's accounts. reportIndex is the day's place among the reported days. */
  report(reportIndex: number, balances: readonly Value[], config: Config): void;
  transfer?(fromAccountId: string, toAccountId: string, day: Day, amount: Value): void;
}

/**
 * How the growth of followed futures is worked out. "plain": by the
 * arithmetic of uncertain.ts, one operation at a time. "daily": the same
 * numbers from one pass over the futures. "leaps": also several days at once
 * where nothing else touches an account, which gives other futures that are
 * as likely. Numbers that are the same in every future are pefigo's in all
 * three.
 */
export type Speed = "plain" | "daily" | "leaps";

export class Chunk {
  private readonly plan: Plan;
  private readonly config: Config;
  private readonly mode: Mode;
  private readonly sink: Sink;
  private readonly ways: Ways;
  readonly accounts: Account[];
  private readonly byId = new Map<string, Account>();
  private moved: Move[] = [];
  private readonly kernels: Kernels | undefined;
  private readonly leaps: boolean;
  private readonly others: OtherAccounts;
  /** The next day to run. */
  day: Day;

  constructor(plan: Plan, config: Config, mode: Mode, sink: Sink, speed: Speed = "leaps") {
    this.plan = plan;
    this.config = config;
    this.mode = mode;
    this.sink = sink;
    this.ways = waysOf(plan.input);
    this.kernels = mode === "paths" && config.paired === true && speed !== "plain" ? new Kernels(config) : undefined;
    this.leaps = this.kernels !== undefined && speed === "leaps";
    this.day = plan.input.start;
    this.accounts = plan.input.accounts.map((input) => this.account(input));
    for (const account of this.accounts) this.byId.set(account.input.id, account);
    this.others = {
      account: (id) => {
        const account = this.byId.get(id);
        if (account === undefined) throw new Error(`no account found for ${id}`);
        return (amount, out) => this.moved.push({ account, amount, out });
      },
    };
  }

  private account(input: AccountInput): Account {
    // The last snapshot on or before the Forecast Start, of snapshots in the order of their days.
    let balance: Value = ZERO;
    for (const snapshot of input.snapshots) {
      if (snapshot.day > this.plan.input.start) break;
      balance = snapshot.balance;
    }
    // A future starts from one number. pefigo keeps an uncertain balance as it is, and draws from it anew in every operation.
    const recorded = balance;
    if (this.mode === "paths") balance = drawn(this.config, balance);
    const growth = input.growth;
    const start = this.plan.input.start;
    let tax: TaxModel | undefined;
    // The Starting Balance is what the account holds when the first day starts, which a tax may count.
    if (input.tax?.kind === "isk") {
      const isk = new IskTax(iskParamsOn(input.tax.params), this.ways);
      isk.open(start, balance, this.ways.iskByQuarterEnd ? [] : this.quarterStarts(input.tax.quarterStarts ?? [], recorded, balance));
      tax = isk;
    } else if (input.tax !== undefined) {
      tax = input.tax.create();
      tax.open?.(start, balance);
    }
    return {
      input,
      balance,
      accrued: undefined,
      dayDeposits: ZERO,
      models: growth?.kind === "models" ? byStart(growth.models) : undefined,
      startup: growth?.kind === "startup" ? new StartupGrowth(growth) : undefined,
      tax,
      own: undefined,
      spare: undefined,
      pending: 0,
    };
  }

  /**
   * What an ISK held at the start of earlier quarters, as the Starting Balance
   * is: one number in every future. A recorded balance that is uncertain is
   * drawn once, so the quarters it stands for, and the start of the forecast
   * if that is the same balance, have the same number in a future.
   */
  private quarterStarts(given: readonly SnapshotInput[], recorded: Value, starting: Value): SnapshotInput[] {
    if (this.mode !== "paths") return [...given];
    const drawnOf = new Map<Value, Value>([[recorded, starting]]);
    return given.map(({ day, balance }) => {
      let one = drawnOf.get(balance);
      if (one === undefined) drawnOf.set(balance, (one = drawn(this.config, balance)));
      return { day, balance: one };
    });
  }

  get done(): boolean {
    return this.day >= this.plan.input.end;
  }

  /** Runs up to days more days. */
  advance(days: number): void {
    const { plan } = this;
    const last = Math.min(plan.input.end, this.day + days);
    for (; this.day < last; this.day++) {
      const day = this.day;
      for (const account of this.accounts) account.dayDeposits = ZERO;
      const charged = plan.charged[day - plan.input.start];
      if (charged !== undefined) this.transfer(charged, day);
      for (let i = 0; i < this.accounts.length; i++) this.grow(this.accounts[i]!, i, day);
      if (this.moved.length > 0) this.settle();
      for (const account of this.accounts) this.appreciate(account, day);
      for (const account of this.accounts) {
        // With growth still to come the balance isn't the day's, and the day is one the tax doesn't need (see due.ts).
        if (account.tax === undefined || account.pending > 0) continue;
        // A tax model may keep the balance it is given.
        account.own = undefined;
        const tax = account.tax.apply(this.config, day, account.balance, account.dayDeposits);
        if (!isZero(tax)) account.balance = sub(this.config, account.balance, tax!);
      }
      const reportIndex = plan.reportIndex[day - plan.input.start]!;
      if (reportIndex >= 0) {
        this.sink.report(
          reportIndex,
          this.accounts.map((a) => a.balance),
          this.config,
        );
        // And so may whoever gets the report.
        for (const account of this.accounts) account.own = undefined;
      }
    }
  }

  /** pefigo's applyDailyTransfers: the day's transfers, by priority. */
  private transfer(charged: readonly number[], day: Day): void {
    const { config } = this;
    // A percent transfer moves a share of what its source held when the first transfer of its priority ran.
    let priority = -9223372036854775808;
    let held = new Map<string, Value | number>();
    for (const index of charged) {
      const transfer = this.plan.transfers[index]!;
      if (transfer.priority !== priority) {
        priority = transfer.priority;
        held = new Map();
        // pefigo takes one sample of every balance here. A future takes its own balance.
        for (const account of this.accounts) held.set(account.input.id, this.mode === "redraw" ? config.sample(account.balance) : account.balance);
      }
      const from = this.byId.get(transfer.fromAccountId);
      const to = this.byId.get(transfer.toAccountId);

      const wanted = this.amount(transfer, from, held);
      let amount = wanted;
      if (to !== undefined && valid(to.input.upperLimit)) {
        // No more than what is missing up to the limit. Above the limit nothing is missing: pefigo has less than nothing there, so that money flows back.
        const room = sub(config, to.input.upperLimit!, to.balance);
        amount = this.ways.overLimitFlowsBack ? mapped([room, wanted], (s) => Math.min(s.sample(room), s.sample(wanted))) : mapped([room, wanted], (s) => Math.min(Math.max(s.sample(room), 0), s.sample(wanted)));
        if (this.mode === "paths") amount = drawn(config, amount);
      }
      this.sink.transfer?.(transfer.fromAccountId, transfer.toAccountId, day, amount);
      if (from !== undefined) from.balance = sub(config, from.balance, amount);
      if (to !== undefined) {
        to.balance = add(config, to.balance, amount);
        to.dayDeposits = add(config, to.dayDeposits, amount);
      }
    }
  }

  /** What a transfer wants to move, before the destination's limit. */
  private amount(transfer: TransferInput, from: Account | undefined, held: Map<string, Value | number>): Value {
    const { config } = this;
    // The outside world holds 0. An account pefigo took no sample of is sampled now, whether the sample is used or not:
    // only where the priority is the smallest int64, the one pefigo starts from.
    let source = held.get(transfer.fromAccountId) ?? (from === undefined ? 0 : this.mode === "redraw" ? config.sample(from.balance) : from.balance);
    if (transfer.amount.kind === "fixed") {
      // In a future, both sides of the transfer get the same number of an uncertain amount.
      return this.mode === "paths" ? drawn(config, transfer.amount.amount) : transfer.amount.amount;
    }
    const percent = transfer.amount.percent;
    if (typeof source !== "number") {
      const same = constant(source);
      if (same === undefined) {
        const balances = drawn(config, source);
        if (balances.kind !== "empirical") throw new Error("a balance that isn't a list of samples");
        return { kind: "empirical", samples: balances.samples.map((balance) => balance * percent) };
      }
      source = same;
    }
    // One number, where pefigo has one sample of the source's balance: a fixed amount in every sample.
    return fixed(source * percent);
  }

  /** pefigo's ApplyGrowth: adds the day's growth of balance and accrued growth to the accrued growth. */
  private grow(account: Account, index: number, day: Day): void {
    const { config } = this;
    let model: GrowthModel | undefined;
    if (account.models !== undefined) {
      model = activeOn(account.models, day);
      if (model === undefined) return;
    } else if (account.startup === undefined || day < 0) {
      // A Startup Share account's growth applies from 1970 on, pefigo's day 0.
      return;
    }
    account.accrued ??= ZERO;
    if (model !== undefined && this.kernels !== undefined) {
      const out = (account.spare ??= new Float64Array(config.samples));
      if (this.leaps) {
        const due = this.plan.due[index]![day - this.plan.input.start] === 1;
        if (account.pending > 0 || (!due && this.kernels.leaps(model, account.balance, account.accrued))) {
          account.pending++;
          if (!due) return;
          const days = account.pending;
          account.pending = 0;
          if (days > 1) {
            this.kernels.leap(model, account.balance, account.accrued, out, days);
            account.accrued = { kind: "empirical", samples: out };
            return;
          }
        }
      }
      if (this.kernels.accrue(model, account.balance, account.accrued, out)) {
        account.accrued = { kind: "empirical", samples: out };
        return;
      }
    }
    const total = add(config, account.balance, account.accrued);
    const growth =
      model === undefined
        ? account.startup!.apply(config, day, total, this.others)
        : model.kind === "fixed"
          ? fixedGrowthOfDay(config, model.annualRate, total)
          : logNormalGrowthOfDay(config, model.annualRate, model.annualVolatility, total);
    account.accrued = add(config, account.accrued, growth);
  }

  /** pefigo's settleMoves: the day's moves in one order whatever order the growth models made them in, by account and then by amount. */
  private settle(): void {
    const moves = this.moved;
    this.moved = [];
    const signedMean = (m: Move) => (m.out ? -mean(m.amount) : mean(m.amount));
    if (moves.length > 1) {
      moves.sort((a, b) => compare(a.account.input.id, b.account.input.id) || compare(signedMean(a), signedMean(b)));
    }
    for (const move of moves) {
      move.account.balance = move.out ? sub(this.config, move.account.balance, move.amount) : add(this.config, move.account.balance, move.amount);
    }
  }

  /** pefigo's ApplyAppreciation: the accrued growth goes into the balance every day, or with a cash flow on its days, to its destination. */
  private appreciate(account: Account, day: Day): void {
    if (isZero(account.accrued)) return;
    const cashFlow = account.input.cashFlow;
    let destination = account;
    if (cashFlow !== undefined) {
      if (!this.plan.matcher(cashFlow.frequency)(day)) return;
      if (cashFlow.destinationId !== "") {
        const other = this.byId.get(cashFlow.destinationId);
        if (other === undefined) throw new Error(`Could not find account with ID ${cashFlow.destinationId}`);
        destination = other;
      }
    }
    const accrued = account.accrued!;
    const balance = destination.balance;
    const n = this.config.samples;
    if (this.kernels !== undefined && accrued.kind === "empirical" && accrued.samples.length === n && balance.kind === "empirical" && balance.samples.length === n) {
      // The sum of the two lists, written over the balance's when that is the account's own.
      const grown = accrued.samples;
      const before = balance.samples;
      const after = before === destination.own ? before : new Float64Array(n);
      for (let i = 0; i < n; i++) after[i] = before[i]! + grown[i]!;
      if (after !== before) {
        destination.balance = { kind: "empirical", samples: after };
        destination.own = after;
      }
    } else {
      destination.balance = add(this.config, balance, accrued);
    }
    account.accrued = ZERO;
  }
}

/** Go's cmp.Compare: texts by their characters, and numbers with NaN before every other. */
function compare<T extends string | number>(a: T, b: T): number {
  if (typeof a === "number" && typeof b === "number" && (Number.isNaN(a) || Number.isNaN(b))) {
    return Number.isNaN(a) ? (Number.isNaN(b) ? 0 : -1) : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}
