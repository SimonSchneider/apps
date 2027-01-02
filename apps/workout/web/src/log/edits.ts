// Changes to what was logged earlier, made from the dashboard. Each says how to
// take it back.
import type { Change, Log } from "./log.ts";
import { cleanName, exerciseId, sessionSets, setsOf, suggestSet } from "./logic.ts";
import type { RecordType } from "./records.ts";
import { replaceInPlans, timeForNewSet } from "./stats.ts";
import type { Session, WorkoutSet } from "./types.ts";

type Thing = { type: RecordType; id: string };

export interface Edit {
  /** The ids of what was written, in the order it was given. */
  ids: string[];
  undo: () => void;
}

/** Writes and removes things at once. */
export function edit(log: Log, { put = [], remove = [] }: { put?: Change[]; remove?: Thing[] }): Edit {
  const known: Thing[] = [...put.flatMap((c) => (c.id ? [{ type: c.type, id: c.id }] : [])), ...remove];
  const before = known.flatMap(({ type, id }) => {
    const thing = log.get(type, id);
    return thing ? [{ ...thing, type } as Change] : [];
  });
  const there = new Set(before.map((c) => c.id));
  const ids = log.putAll(put);
  log.remove(remove.map((r) => r.id));
  const added = ids.filter((id) => !there.has(id));
  return {
    ids,
    undo: () => {
      log.remove(added);
      log.putAll(before);
    },
  };
}

const typed = <T extends RecordType>(type: T, things: object[]) => things.map((t) => ({ ...t, type }) as Change);
const named = (type: RecordType, things: { id: string }[]): Thing[] => things.map(({ id }) => ({ type, id }));

/** What someone called it, or what its id says if another device renamed it. */
export function nameOf(log: Log, id: string): string {
  return log.get("exercise", id)?.name ?? (id.replace(/^ex-/, "").replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase()) || "Unknown");
}

/**
 * Every exercise, including ones that only exist through their sets: another
 * device may have logged under a name that was changed here.
 */
export function allExercises(log: Log): { id: string; name: string }[] {
  const ids = new Set([...log.all("exercise").map((e) => e.id), ...log.all("set").map((s) => s.exerciseId)]);
  return [...ids].map((id) => ({ id, name: nameOf(log, id) }));
}

export function deleteWorkout(log: Log, session: Session): Edit {
  return edit(log, { remove: [{ type: "session", id: session.id }, ...named("set", sessionSets(log.all("set"), session.id))] });
}

export function moveWorkout(log: Log, moved: { session: Session; sets: WorkoutSet[] }): Edit {
  return edit(log, { put: [...typed("session", [moved.session]), ...typed("set", moved.sets)] });
}

/** What a set is, apart from when and where it was done. */
export type Lifted = Pick<WorkoutSet, "weight" | "reps" | "warmup">;

/** What another set of the exercise probably is: the same as the last one. */
export function likeLast(log: Log, session: Session, exerciseId: string): Lifted {
  const [sessions, sets] = [log.all("session"), log.all("set")];
  const { weight, reps, warmup } = setsOf(sets, session.id, exerciseId).at(-1) ?? suggestSet({ sessions, sets, sessionId: session.id, exerciseId });
  return { weight, reps, warmup };
}

/** Adds a set, like the last one of the exercise unless it's given. Returns its id. */
export function addSet(log: Log, session: Session, exerciseId: string, lifted = likeLast(log, session, exerciseId), now = Date.now()): string {
  return log.put("set", { sessionId: session.id, exerciseId, ...lifted, at: timeForNewSet(session, log.all("set"), exerciseId, now) });
}

/** Makes sure there's an exercise with this name. Returns its id, or undefined for what isn't a name. */
export function ensureExercise(log: Log, name: string): string | undefined {
  const id = exerciseId(name);
  if (id === "ex-") return undefined;
  if (!log.get("exercise", id)) log.put("exercise", { id, name: cleanName(name) });
  return id;
}

/**
 * Exercise ids come from the name, so a new name means a new id and the sets
 * move over. If that id already exists the two become one.
 */
export function renameExercise(log: Log, from: string, name: string): { id: string; message?: string; undo: () => void } {
  const id = exerciseId(name);
  const clean = cleanName(name);
  if (id === from) return { id, undo: edit(log, { put: [{ type: "exercise", id, name: clean }] }).undo };
  const target = log.get("exercise", id);
  const moved = log.all("set").filter((s) => s.exerciseId === from);
  const plans = replaceInPlans(log.all("routine"), log.all("session"), from, id);
  const { undo } = edit(log, {
    put: [
      ...(target ? [] : [{ type: "exercise" as const, id, name: clean }]),
      ...typed("set", moved.map((s) => ({ ...s, exerciseId: id }))),
      ...typed("routine", plans.routines),
      ...typed("session", plans.sessions),
    ],
    remove: [{ type: "exercise", id: from }],
  });
  return { id, message: target ? `Merged into ${target.name}` : `Renamed to ${clean}`, undo };
}

/** Deletes an exercise with its sets, and the workouts that consisted of nothing else. */
export function deleteExercise(log: Log, id: string): Edit {
  const sets = log.all("set");
  const own = sets.filter((s) => s.exerciseId === id);
  const kept = new Set(sets.filter((s) => s.exerciseId !== id).map((s) => s.sessionId));
  const emptied = [...new Set(own.map((s) => s.sessionId))].filter((session) => !kept.has(session) && log.get("session", session)?.endedAt);
  const plans = replaceInPlans(log.all("routine"), log.all("session"), id);
  return edit(log, {
    put: [...typed("routine", plans.routines), ...typed("session", plans.sessions.filter((s) => !emptied.includes(s.id)))],
    remove: [{ type: "exercise", id }, ...named("set", own), ...emptied.map((session) => ({ type: "session" as const, id: session }))],
  });
}
