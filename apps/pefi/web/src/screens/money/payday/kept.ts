// What someone did on a payday: the amounts they typed and the moves they
// ticked off as made in the bank. It is kept on the device and not in the
// economy: nothing stored has a place for it, and it is about one sitting. Only
// the latest days are kept.
import { useMemo, useState } from "preact/hooks";
import { round } from "../../../calc/gonum.ts";
import type { Move } from "../../../calc/plans/index.ts";

export interface Kept {
  /** The amounts typed, by the ID of their Transfer Template. */
  entered: Record<string, number>;
  /** The moves that are made, each as `moveKey` names it. */
  done: string[];
}

/** How many days are remembered. */
const DAYS = 8;

const key = (economyId: string): string => `pefi.payday.${economyId}`;

/** A move by its accounts and its amount: one whose amount changes after it was ticked is another move, and isn't made yet. */
export const moveKey = (move: Move): string => `${move.from}>${move.to}=${move.amount}`;

/** A tick from when moves still had fractions, as the move is named now: what was made in the bank stays made. */
const inWhole = (key: string): string => key.replace(/=(-?\d+\.\d+)$/, (_, amount: string) => `=${round(Number(amount))}`);

function readAll(economyId: string): Record<string, Kept> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(key(economyId)) ?? "{}");
    return all !== null && typeof all === "object" && !Array.isArray(all) ? (all as Record<string, Kept>) : {};
  } catch {
    return {};
  }
}

/** What is kept of a day, read with care: someone else may have written the storage. */
export function readKept(economyId: string, day: string): Kept {
  const kept = readAll(economyId)[day];
  const entered: Record<string, number> = {};
  if (kept && typeof kept.entered === "object" && kept.entered !== null) {
    for (const [id, value] of Object.entries(kept.entered)) if (typeof value === "number" && Number.isFinite(value)) entered[id] = value;
  }
  return { entered, done: kept && Array.isArray(kept.done) ? kept.done.filter((d): d is string => typeof d === "string").map(inWhole) : [] };
}

/** Keeps a day, and of the others the latest. A day with nothing typed and nothing ticked isn't kept. */
export function writeKept(economyId: string, day: string, kept: Kept): void {
  const all = readAll(economyId);
  if (Object.keys(kept.entered).length === 0 && kept.done.length === 0) delete all[day];
  else all[day] = kept;
  const latest = Object.keys(all).sort().slice(-DAYS);
  try {
    localStorage.setItem(key(economyId), JSON.stringify(Object.fromEntries(latest.map((d) => [d, all[d]]))));
  } catch {
    // Without storage, it is kept for as long as the screen is open.
  }
}

export interface Keeping {
  /** Takes an amount as typed, or with undefined takes it away again. */
  enter: (templateId: string, amount: number | undefined) => void;
  /** Ticks a move off, or takes the tick away. */
  tick: (move: string, done: boolean) => void;
}

/** What is kept of a day of an economy, and the ways to change it. */
export function useKept(economyId: string, day: string): [Kept, Keeping] {
  const [changes, setChanges] = useState(0);
  const [unstored, setUnstored] = useState<{ day: string; kept: Kept }>();
  const kept = useMemo(() => (unstored?.day === day ? unstored.kept : readKept(economyId, day)), [economyId, day, changes]);
  const write = (next: Kept) => {
    writeKept(economyId, day, next);
    setUnstored({ day, kept: next });
    setChanges((n) => n + 1);
  };
  return [
    kept,
    {
      enter: (id, amount) => {
        const entered = { ...kept.entered };
        if (amount === undefined) delete entered[id];
        else entered[id] = amount;
        write({ ...kept, entered });
      },
      tick: (move, done) => write({ ...kept, done: done ? [...kept.done.filter((d) => d !== move), move] : kept.done.filter((d) => d !== move) }),
    },
  ];
}
