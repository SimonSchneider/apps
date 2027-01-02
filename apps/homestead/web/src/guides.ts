// Guides, which say how something is done step by step, and the round of
// doing one that's under way.
import { atEnd, byPosition, move } from "platform/order.ts";
import type { Row, Store } from "platform/sync/store.ts";

export type Guide = Row<"guide">;
export type Step = Row<"step">;
export type Contact = Row<"contact">;

/** A step without a position is from a device that didn't say, and comes first. */
const placed = (step: Step) => ({ id: step.id, position: step.position ?? 0 });

/** A guide's steps, in the order to do them. */
export function stepsOf(steps: readonly Step[], guide: string): Step[] {
  return steps.filter((step) => step.guide === guide).toSorted((a, b) => byPosition(placed(a), placed(b)));
}

export const isDone = (step: Pick<Step, "doneAt">): boolean => step.doneAt !== null;

/** Adds a step after the others. */
export function addStep(store: Store, guide: Guide, text: string): string {
  const steps = stepsOf(store.all("step", guide.scope), guide.id);
  return store.create("step", guide.scope, { guide: guide.id, position: atEnd(steps.map(placed)), text });
}

/** Moves a step one up or down. Does nothing at the ends. */
export function moveStep(store: Store, guide: Guide, step: Step, by: -1 | 1): void {
  const steps = stepsOf(store.all("step", guide.scope), guide.id);
  const from = steps.findIndex((s) => s.id === step.id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= steps.length) return;
  store.batch(() => {
    for (const { id, position } of move(steps.map(placed), from, to)) store.update(store.get("step", id)!, { position });
  });
}

/** Says that a step is done in this round, or that it isn't. */
export function tick(store: Store, step: Step, done: boolean, now = Date.now()): void {
  if (isDone(step) !== done) store.update(step, { doneAt: done ? now : null });
}

/** Ends the round, so that the next one starts with nothing done. Returns a way to take that back. */
export function startOver(store: Store, guide: Guide): () => void {
  const done = stepsOf(store.all("step", guide.scope), guide.id).filter(isDone);
  store.batch(() => done.forEach((step) => store.update(step, { doneAt: null })));
  return () =>
    store.batch(() => {
      for (const { id, doneAt } of done) {
        const step = store.get("step", id);
        if (step && !isDone(step)) store.update(step, { doneAt });
      }
    });
}

/** The occasions that guides are for, each once, as first written. "winter" and "Winter " are one. */
export function occasionsOf(guides: readonly Guide[], language: string): string[] {
  const found = new Map<string, string>();
  for (const { occasion } of guides) {
    const name = occasion.trim();
    if (name && !found.has(occasionKey(name))) found.set(occasionKey(name), name);
  }
  return [...found.values()].sort(new Intl.Collator(language, { sensitivity: "base" }).compare);
}

export const occasionKey = (occasion: string): string => occasion.trim().toLocaleLowerCase();
