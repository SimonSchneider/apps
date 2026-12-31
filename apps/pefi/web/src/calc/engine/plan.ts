/**
 * What is the same for every chunk of a forecast's futures, worked out once:
 * which transfers are charged on which day, and which days are reported.
 */
import type { Day } from "../day.ts";
import { appliesOn } from "../growth.ts";
import { compile } from "../pattern.ts";
import { dueDays } from "./due.ts";
import type { ForecastInput, SeriesInput, TransferInput } from "./types.ts";

export interface Plan {
  readonly input: ForecastInput;
  /** How many days are run. */
  readonly length: number;
  /** The transfers by priority, and those of one priority in the order given. */
  readonly transfers: readonly TransferInput[];
  /** For each day from the start, the transfers charged on it, as indexes into transfers, in order. undefined for none. */
  readonly charged: readonly (readonly number[] | undefined)[];
  /** The reported days, in order. */
  readonly reportDays: readonly Day[];
  /** For each day from the start, its place in reportDays, or -1. */
  readonly reportIndex: Int32Array;
  /** For each account and each day from the start, whether its balance has to be up to date then (see due.ts). */
  readonly due: readonly Uint8Array[];
  /** Each series as places in the input's accounts. */
  readonly series: readonly { readonly id: string; readonly accounts: readonly number[] }[];
  /** A date pattern made ready, kept for the next chunk. It throws for one that isn't a pattern, when it is first needed, as pefigo panics. */
  matcher(pattern: string): (day: Day) => boolean;
}

export function plan(input: ForecastInput, series: readonly SeriesInput[] | undefined): Plan {
  const { start, end } = input;
  const length = Math.max(0, end - start);
  const matchers = new Map<string, (day: Day) => boolean>();
  const matcher = (pattern: string) => {
    let m = matchers.get(pattern);
    if (m === undefined) matchers.set(pattern, (m = compile(pattern)));
    return m;
  };

  // A stable sort, so that transfers of one priority keep the schedule's order.
  const transfers = [...input.transfers].sort((a, b) => a.priority - b.priority);
  const charged: (number[] | undefined)[] = new Array(length).fill(undefined);
  transfers.forEach((transfer, index) => {
    if (!transfer.enabled) return;
    const first = Math.max(start, transfer.from);
    const last = transfer.to === null ? end : Math.min(end, transfer.to);
    if (first >= last) return;
    const matches = matcher(transfer.recurrence);
    for (let day = first; day < last; day++) {
      if (appliesOn(transfer.from, transfer.to, day) && matches(day)) (charged[day - start] ??= []).push(index);
    }
  });

  const reportDays: Day[] = [];
  const reportIndex = new Int32Array(length).fill(-1);
  if (length > 0) {
    const reported = matcher(input.interval);
    for (let day = start; day < end; day++) {
      if (reported(day)) {
        reportIndex[day - start] = reportDays.length;
        reportDays.push(day);
      }
    }
  }

  const indexOf = new Map(input.accounts.map((account, i) => [account.id, i]));
  const resolved = (series ?? input.accounts.map((account) => ({ id: account.id, accountIds: [account.id] }))).map((s) => ({
    id: s.id,
    accounts: s.accountIds.map((id) => {
      const index = indexOf.get(id);
      if (index === undefined) throw new Error(`series ${s.id} has an account that the forecast doesn't: ${id}`);
      return index;
    }),
  }));

  const due = dueDays(input, transfers, charged, reportIndex, matcher);
  return { input, length, transfers, charged, reportDays, reportIndex, due, series: resolved, matcher };
}
