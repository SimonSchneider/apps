// An order that people choose, such as the steps of something. Each row has a
// number, and moving one changes only its own, so that two people who move
// different rows at once both get what they did.

export interface Placed {
  id: string;
  position: number;
}

/** By position. Two rows that got the same one on two devices are in the same order everywhere. */
export const byPosition = (a: Placed, b: Placed): number => a.position - b.position || (a.id < b.id ? -1 : 1);

/** The new positions that move one of the sorted rows. Usually that's one. */
export function move(rows: Placed[], from: number, to: number): Placed[] {
  const order = [...rows];
  const [row] = order.splice(from, 1);
  if (!row || from === to) return [];
  order.splice(to, 0, row);
  const before = order[to - 1]?.position ?? -Infinity;
  const after = order[to + 1]?.position ?? Infinity;
  const position = before === -Infinity ? after - 1 : after === Infinity ? before + 1 : (before + after) / 2;
  if (before < position && position < after) return [{ id: row.id, position }];
  return order.map(({ id }, i) => ({ id, position: i }));
}

/** The position of a new row after all of these. */
export const atEnd = (rows: Placed[]): number => Math.max(-1, ...rows.map((row) => row.position)) + 1;
