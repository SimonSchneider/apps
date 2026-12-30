// The logic was moved here from src/*.js. These run both on made-up logs, and go
// away together with the old app.
import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error It has no types.
import * as oldLogic from "../../src/logic.js";
// @ts-expect-error It has no types.
import * as oldStats from "../../src/stats.js";
import * as L from "../src/log/logic.ts";
import * as S from "../src/log/stats.ts";
import type { Routine, Session, WorkoutSet } from "../src/log/types.ts";

/** The same numbers in every run. */
function random(seed: number) {
  return (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 0x80000000) * below);
  };
}

const exercises = ["Squat", "Bench Press", "Barbell Row", "Dip", "Knäböj", "Curl"].map((name) => ({ id: L.exerciseId(name), name }));
const DAY = 86400000;
const NOW = new Date(2026, 11, 16, 20).getTime();

function madeUp(seed: number) {
  const rnd = random(seed);
  const pick = () => exercises[rnd(exercises.length)]!.id;
  const list = () => [...new Set(Array.from({ length: rnd(5) }, pick))];
  const routines: Routine[] = Array.from({ length: rnd(4) }, (_, i) => ({ id: `r${i}`, name: `Workout ${"AB"[rnd(2)]}`, exercises: list(), createdAt: rnd(3) }));
  const sessions: Session[] = [];
  const sets: WorkoutSet[] = [];
  const count = rnd(25);
  for (let i = 0; i < count; i++) {
    const startedAt = NOW - (count - i) * DAY * (1 + rnd(3)) + rnd(5) * 3600000;
    const plan = rnd(3) ? undefined : list();
    sessions.push({ id: `s${i}`, startedAt, endedAt: i === count - 1 && rnd(2) ? null : startedAt + 3600000, ...(plan && { plan, routineId: `r${rnd(5)}` }) });
    for (let k = rnd(12); k > 0; k--) {
      sets.push({ id: `set${sets.length}`, sessionId: `s${i}`, exerciseId: pick(), weight: rnd(8) * 12.5, reps: 1 + rnd(12), warmup: !rnd(4), at: startedAt + rnd(60) * 60000 });
    }
  }
  return { routines, sessions, sets };
}

test("everything it infers is as before", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { routines, sessions, sets } = madeUp(seed);
    const same = (now: unknown, before: unknown, what: string) => assert.deepEqual(now, before, `${what} of log ${seed}`);
    same(L.prSetIds(sets), oldLogic.prSetIds(sets), "records");
    same(L.dueRoutine(routines, sessions, sets), oldLogic.dueRoutine(routines, sessions, sets), "due routine");
    same(L.defaultRoutineName(routines), oldLogic.defaultRoutineName(routines), "routine name");
    same(S.weekSummary(sessions, sets, NOW), oldStats.weekSummary(sessions, sets, NOW), "week");
    same(S.calendar(sessions, sets, NOW), oldStats.calendar(sessions, sets, NOW), "calendar");
    same(S.recordLog(sets), oldStats.recordLog(sets), "record log");
    for (const session of [null, ...sessions]) {
      const sessionId = session?.id ?? null;
      const args = { sessions, sets, exercises, routines, sessionId };
      const suggested = L.suggestExercises(args);
      same(suggested, oldLogic.suggestExercises(args), "suggestions");
      if (!session) continue;
      same(L.summarize(sets, session.id), oldLogic.summarize(sets, session.id), "summary");
      same(L.lastActivity(session, sets), oldLogic.lastActivity(session, sets), "last activity");
      const moved = S.moveSession(session, sets, session.startedAt + 1000, session.startedAt + 1800000);
      same([moved.session, ...moved.sets], oldStats.moveSession(session, sets, session.startedAt + 1000, session.startedAt + 1800000), "moved workout");
      for (const { id } of exercises) {
        const next = L.suggestSet({ ...args, sessionId: session.id, exerciseId: id });
        same(next, oldLogic.suggestSet({ ...args, exerciseId: id }), "next set");
        const weight = next.weight + 2.5;
        same(L.inferWarmup({ ...next, weight }), oldLogic.inferWarmup({ ...next, weight }), "warm-up");
        const around = { done: L.exerciseOrder(sets, session.id), picked: [], suggested: suggested.suggested, currentId: id };
        same(L.neighbours(around), oldLogic.neighbours(around), "neighbours");
        same(S.timeForNewSet(session, sets, id, NOW), oldStats.timeForNewSet(session, sets, id, NOW), "time of a new set");
        const own = L.setsOf(sets, session.id, id);
        same(S.matchSets(own, next.previous), oldStats.matchSets(own, next.previous), "sets of last time");
      }
    }
    for (const { id } of exercises) {
      const history = S.exerciseHistory(sessions, sets, id);
      same(history, oldStats.exerciseHistory(sessions, sets, id), "history");
      same(S.isBodyweight(history), oldStats.isBodyweight(history), "bodyweight");
      const own = sets.filter((s) => s.exerciseId === id);
      same(S.bestByReps(own), oldStats.bestByReps(own), "best by reps");
      const max = history.map((h) => h.max);
      if (max.length) same(S.niceTicks(Math.min(...max), Math.max(...max)), oldStats.niceTicks(Math.min(...max), Math.max(...max)), "ticks");
      for (const to of [null, exercises[0]!.id]) {
        const plans = S.replaceInPlans(routines, sessions, id, to);
        same([...plans.routines, ...plans.sessions], oldStats.replaceInPlans(routines, sessions, id, to), "plans");
      }
    }
  }
});

test("everything it writes is as before", () => {
  for (const { id, name } of exercises) assert.equal(id, oldLogic.exerciseId(name));
  for (const n of [0, 1, 2.5, 60, 61.25, 100.125]) {
    assert.equal(L.fmtWeight(n), oldLogic.fmtWeight(n));
    assert.equal(L.fmtClock(n * 61000), oldLogic.fmtClock(n * 61000));
    assert.equal(L.fmtDuration(n * 61000), oldLogic.fmtDuration(n * 61000));
    assert.equal(L.fmtDay(NOW - n * DAY, NOW), oldLogic.fmtDay(NOW - n * DAY, NOW));
    for (const dir of [1, -1]) assert.equal(L.stepValue(n, 2.5, dir), oldLogic.stepValue(n, 2.5, dir));
  }
  for (const text of ["62,5", " 7.6", "abc", "", "-3", "1e9"]) {
    assert.equal(L.parseNumber(text, { decimals: 2 }), oldLogic.parseNumber(text, { decimals: 2 }));
  }
});
