// The workout that's going on, and what's being chosen for it.
import { deleteWorkout, ensureExercise, nameOf, type Edit } from "./log/edits.ts";
import type { Log } from "./log/log.ts";
import * as L from "./log/logic.ts";
import type { Exercise, Routine, Session, WorkoutSet } from "./log/types.ts";

const STALE_AFTER = 4 * 60 * 60 * 1000; // an unfinished workout this old is closed
const SLIP = 500; // a second tap on Log this soon after the first is a slip of the thumb

/** How long the workout screen says what was just done, and offers to undo it. */
export const SAID_FOR = 10_000;

/** The set about to be logged. */
export interface Draft {
  key: string;
  weight: number;
  reps: number;
  warmup: boolean;
  /** Whether someone said themselves if it's a warm-up. */
  manual: boolean;
  suggested: L.NextSet;
}

/** What was just done to a set, such as "Logged" "60 × 5", and how to take it back. */
export interface Said {
  what: string;
  set: string;
  undo: () => void;
  at: number;
}

/**
 * What happens in a workout, on top of the log. What isn't logged yet, such as
 * the weight dialled in, is only kept here, for as long as the app is open.
 */
export class Training {
  readonly log: Log;
  /** The exercise being logged. */
  exerciseId: string | undefined;
  /** The exercise of the plan that the one picked next replaces. */
  swap: string | undefined;
  /** Whether the picker was opened from the workout, so that Back returns there. */
  pickerPushed = false;
  /** A routine that isn't saved yet, as it has no exercises, and the name typed for it. */
  newRoutine: { id: string; name: string } | undefined;
  /** The routine whose name is to be typed over when it opens. */
  naming: string | undefined;
  /** What the workout screen says for a while, in place of a message at the bottom where the thumb is. */
  said: Said | undefined;
  private draft: Draft | undefined;
  /** Drafts of exercises switched away from, by their keys. */
  private readonly parked = new Map<string, Draft>();
  /** Exercises chosen in the picker, in that order. */
  private picked: { sessionId: string | undefined; id: string }[] = [];
  /** When a set was last logged with nothing dialled since. */
  private loggedAt = 0;
  private readonly listeners = new Set<() => void>();

  constructor(log: Log) {
    this.log = log;
  }

  /** Calls f when what isn't in the log changes. */
  subscribe(f: () => void): () => void {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  }

  private changed(): void {
    for (const f of this.listeners) f();
  }

  sessions = (): Session[] => this.log.all("session");
  sets = (): WorkoutSet[] => this.log.all("set");
  exercises = (): Exercise[] => this.log.all("exercise");
  routines = (): Routine[] => this.log.all("routine");
  nameOf = (id: string): string => nameOf(this.log, id);

  active(): Session | undefined {
    return this.open()[0];
  }

  private open(): Session[] {
    return this.sessions()
      .filter((s) => !s.endedAt)
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  suggestions(sessionId: string | null = null) {
    return L.suggestExercises({ sessions: this.sessions(), sets: this.sets(), exercises: this.exercises(), routines: this.routines(), sessionId });
  }

  due(): Routine | null {
    return L.dueRoutine(this.routines(), this.sessions(), this.sets());
  }

  startLabel(): string {
    const due = this.due();
    return due ? `Start ${due.name}` : "Start workout";
  }

  routineName(session: Session): string | undefined {
    return this.log.get("routine", session.routineId)?.name;
  }

  /** What to start instead of the routine that is due. null is none at all. */
  otherStarts(): { label: string; routine: Routine | null }[] {
    const due = this.due();
    if (!due) return [];
    const others = L.sortRoutines(this.routines()).filter((r) => r.exercises.length && r.id !== due.id);
    return [...others.map((routine) => ({ label: routine.name, routine })), { label: "No routine", routine: null }];
  }

  /** Starts a workout by the routine that is due, another one, or with null none at all. */
  start(routine: Routine | null = this.due()): void {
    const id = this.log.put("session", { startedAt: Date.now(), endedAt: null, ...(routine && { routineId: routine.id, plan: routine.exercises }) });
    this.exerciseId = this.suggestions(id).suggested[0];
    this.draft = undefined;
    this.changed();
  }

  /** Whether anything was left of it: a workout without sets goes away. */
  finish(session: Session): boolean {
    this.leave();
    const any = L.sessionSets(this.sets(), session.id).length > 0;
    if (any) this.log.put("session", { id: session.id, endedAt: Date.now() });
    else this.log.remove([session.id]);
    return any;
  }

  private leave(): void {
    this.exerciseId = undefined;
    this.draft = undefined;
    this.said = undefined;
  }

  /** Only the latest workout can be picked up again, and only for a few hours. */
  canContinue(session: Session): boolean {
    return !!session.endedAt && !this.active() && Date.now() - session.endedAt < STALE_AFTER && this.sessions().every((s) => s.startedAt <= session.startedAt);
  }

  continue(session: Session): void {
    this.log.put("session", { id: session.id, endedAt: null });
  }

  discard(session: Session): Edit {
    this.leave();
    return deleteWorkout(this.log, session);
  }

  /** Closes workouts that were never finished, and extra ones if several are open. */
  closeStale(): void {
    this.open().forEach((session, i) => {
      const last = L.lastActivity(session, this.sets());
      if (i === 0 && Date.now() - last < STALE_AFTER) return;
      if (L.sessionSets(this.sets(), session.id).length) this.log.put("session", { id: session.id, endedAt: last });
      else this.log.remove([session.id]);
    });
  }

  /** The exercise to log now, or undefined if one has to be picked. */
  current(session: Session): string | undefined {
    return (this.exerciseId ??= L.sessionSets(this.sets(), session.id).at(-1)?.exerciseId ?? this.suggestions(session.id).suggested[0]);
  }

  /** Shows another exercise. What was dialled in for the current one is kept for when it's back. */
  switchTo(id: string): void {
    if (this.draft) this.parked.set(this.draft.key, this.draft);
    this.exerciseId = id;
    this.draft = undefined;
    this.changed();
  }

  /** After an exercise got another id. */
  renamed(from: string, to: string): void {
    if (this.exerciseId !== from) return;
    this.exerciseId = to;
    this.draft = undefined;
    this.changed();
  }

  /** Picks an exercise by name, a new one too. */
  choose(name: string): void {
    const id = ensureExercise(this.log, name);
    if (!id) return;
    const session = this.active();
    if (this.swap && session?.plan) {
      this.log.put("session", { id: session.id, plan: L.swapInPlan(session.plan, this.swap, id) });
      this.picked = this.picked.filter((p) => p.id !== this.swap);
    }
    this.swap = undefined;
    if (!this.picked.some((p) => p.id === id && p.sessionId === session?.id)) this.picked.push({ sessionId: session?.id, id });
    this.switchTo(id);
  }

  /** The exercises before and after the current one. */
  neighbours(session: Session, currentId: string) {
    return L.neighbours({
      done: L.exerciseOrder(this.sets(), session.id),
      picked: this.picked.filter((p) => p.sessionId === session.id && this.log.get("exercise", p.id)).map((p) => p.id),
      suggested: this.suggestions(session.id).suggested,
      currentId,
    });
  }

  /** The set about to be logged. It stays while other things change, until a set of the exercise is logged or removed. */
  draftFor(session: Session, exerciseId: string): Draft {
    const done = L.setsOf(this.sets(), session.id, exerciseId).length;
    const key = `${session.id}|${exerciseId}|${done}`;
    if (this.draft?.key !== key) {
      this.draft = this.parked.get(key);
      this.parked.delete(key);
    }
    if (!this.draft) {
      const suggested = L.suggestSet({ sessions: this.sessions(), sets: this.sets(), sessionId: session.id, exerciseId });
      const { weight, reps, warmup } = suggested;
      this.draft = { key, weight, reps, warmup, manual: false, suggested };
    }
    return this.draft;
  }

  /** Changes the set about to be logged. */
  dial(draft: Draft, fields: Partial<Draft>): void {
    Object.assign(draft, fields);
    this.loggedAt = 0;
  }

  /**
   * Logs the set, and says so for a while with a way back. A second tap right
   * after the first, with nothing dialled in between, is a slip and does nothing:
   * then it returns false.
   */
  logSet(session: Session, exerciseId: string, draft: Draft, now = Date.now()): boolean {
    if (now - this.loggedAt < SLIP) return false;
    this.loggedAt = now;
    const { weight, reps, warmup } = draft;
    const id = this.log.put("set", { sessionId: session.id, exerciseId, weight, reps, warmup, at: now });
    this.say("Logged", { weight, reps }, () => {
      this.parked.set(draft.key, draft); // as it was dialled in
      this.log.remove([id]);
    });
    return true;
  }

  /** Has the workout screen say what was done to a set, with a way to undo it. */
  say(what: string, set: { weight: number; reps: number }, undo: () => void): void {
    this.said = { what, set: L.fmtSet(set), undo, at: Date.now() };
    this.changed();
  }

  /** Takes back what is being said. */
  unsay(): void {
    const said = this.said;
    this.said = undefined;
    this.loggedAt = 0;
    said?.undo();
    this.changed();
  }
}
