import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import { navigate, scroller } from "platform/ui/router.tsx";
import { useChanges } from "platform/ui/hooks.ts";
import type { Watch } from "../health.ts";
import { fmtClock, fmtDuration, fmtSet, inferWarmup, prSetIds, sessionSets, summarize } from "../log/logic.ts";
import type { Session, WorkoutSet } from "../log/types.ts";
import type { Draft } from "../training.ts";
import { workoutPath } from "../ui/address.ts";
import { adjustRest, primeAudio, REST_STEP, restTarget } from "../ui/alerts.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { Header, SetChip, Stepper, WarmupToggle, WeightStepper } from "../ui/widgets.tsx";

const REST_IDLE_AFTER = 15 * 60 * 1000;
const LONG_NAME = 24; // characters from which an exercise's name is set smaller, to fit

/**
 * Logging a workout. The Log button is pressed without looking, so everything
 * above it has a height that never changes: what can be long is cut or scrolls
 * sideways.
 */
export function Workout({ session }: { session: Session }) {
  const training = useTraining();
  const { nameOf } = training;
  const current = training.current(session);
  useEffect(() => {
    if (current) return;
    training.pickerPushed = false;
    training.swap = undefined;
    navigate("/pick", { replace: true });
  }, [current]);
  if (!current) return null;

  const allSets = training.sets();
  const inSession = sessionSets(allSets, session.id);
  const done = inSession.filter((s) => s.exerciseId === current);
  const prs = prSetIds(allSets);
  const draft = training.draftFor(session, current);
  const { previous, template } = draft.suggested;
  const others = summarize(allSets, session.id).filter((g) => g.exerciseId !== current);
  const { previousId, nextId } = training.neighbours(session, current);
  const routine = training.routineName(session);

  const openPicker = (swap?: string) => {
    training.pickerPushed = true;
    training.swap = swap;
    // The exercise that's picked shows from the top, as one that's switched to
    // does. Coming back goes to where the screen was left, so it's left there.
    scroller().scrollTop = 0;
    navigate("/pick");
  };
  const switchTo = (id: string) => {
    training.switchTo(id);
    scroller().scrollTop = 0;
  };
  const switchButton = (id: string, label: string, side: string) => (
    <button type="button" class={`btn ${side}`} onClick={() => switchTo(id)}>
      <small>{label}</small>
      <span class="switch-name">{nameOf(id)}</span>
    </button>
  );
  // On one line, so that the bar is as high with a heart rate as without.
  const elapsed = (
    <span class="times">
      <Elapsed since={session.startedAt} />
      <Pulse />
    </span>
  );
  return (
    <main class="view workout">
      <Header
        back="/"
        name={routine ?? "Workout"}
        title={
          routine ? (
            <span class="workout-title">
              <span class="cut">{routine}</span>
              {elapsed}
            </span>
          ) : (
            elapsed
          )
        }
        action={
          <button type="button" class="bar-action" onClick={() => navigate(training.finish(session) ? workoutPath(session.id) : "/", { replace: true })}>
            Finish
          </button>
        }
      />
      <Rest last={inSession.at(-1)} />
      {/* Changing an exercise of the plan before doing it means doing another one instead. */}
      <button type="button" class="exercise" aria-label={`Exercise: ${nameOf(current)}. Change`} onClick={() => openPicker(!done.length && session.plan?.includes(current) ? current : undefined)}>
        <span class={`exercise-name${nameOf(current).length >= LONG_NAME ? " long" : ""}`}>{nameOf(current)}</span>
        <span class="exercise-change">Change</span>
      </button>
      <SetsDone sets={done} prs={prs} />
      <LastTime sets={previous} like={template} at={Math.min(done.length, previous.length - 1)} />
      <NextSet
        key={draft.key}
        draft={draft}
        number={done.filter((s) => !s.warmup).length + 1}
        onChange={(fields) => training.dial(draft, fields)}
        onLog={() => training.logSet(session, current, draft)}
      />
      {(previousId || nextId) && (
        <div class="switch">
          {previousId && switchButton(previousId, "‹ Previous", "to-previous")}
          {nextId && switchButton(nextId, "Next ›", "to-next")}
        </div>
      )}
      <button type="button" class="btn ghost" onClick={() => openPicker()}>
        {nextId ? "Other exercise" : "Next exercise"}
      </button>
      {others.length > 0 && (
        <>
          <h2>Done today</h2>
          {others.map((g) => (
            <button key={g.exerciseId} type="button" class="card" onClick={() => switchTo(g.exerciseId)}>
              <div class="card-head">
                <strong>{nameOf(g.exerciseId)}</strong>
              </div>
              <div class="chips">
                {g.sets.map((s) => (
                  <SetChip key={s.id} set={s} prs={prs} />
                ))}
              </div>
            </button>
          ))}
        </>
      )}
    </main>
  );
}

/** The sets of this exercise, on one row. The latest is in view, and the others are a swipe away. */
function SetsDone({ sets, prs }: { sets: WorkoutSet[]; prs: Set<string> }) {
  const { training } = useApp();
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    row.current!.scrollLeft = row.current!.scrollWidth;
  }, [sets.at(-1)?.id]);
  return (
    <div ref={row} class="chips one-row" role="group" aria-label="Sets done">
      {sets.length ? sets.map((s, i) => <SetChip key={s.id} set={s} prs={prs} edit={i + 1} onDeleted={(undo) => training.say("Deleted", s, undo)} />) : <span class="hint">No sets yet</span>}
    </div>
  );
}

/** What was done the last time, on one row. The set that the next one is like is bold, and the one at its place is in view. */
function LastTime({ sets, like, at }: { sets: WorkoutSet[]; like: WorkoutSet | null; at: number }) {
  const row = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const set = row.current?.children[at] as HTMLElement | undefined;
    if (set) row.current!.scrollLeft = set.offsetLeft - (row.current!.clientWidth - set.offsetWidth) / 2;
  }, [sets[at]?.id]);
  return (
    <div class="last">
      <span class="last-label">{sets.length ? "Last time" : "First time"}</span>
      <span ref={row} class="last-sets">
        {sets.map((s) => (
          <span key={s.id} class={`last-set${s.warmup ? " warm" : ""}${s === like ? " now" : ""}`}>
            {fmtSet(s)}
          </span>
        ))}
      </span>
    </div>
  );
}

/** The set about to be logged. The draft keeps what's dialled in when this goes away. */
function NextSet({ draft, number, onChange, onLog }: { draft: Draft; number: number; onChange: (fields: Partial<Draft>) => void; onLog: () => boolean }) {
  const [, changed] = useReducer((n: number, _: void) => n + 1, 0);
  const change = (fields: Partial<Draft>) => {
    onChange(fields);
    changed();
  };
  return (
    <>
      <WeightStepper value={draft.weight} onChange={(weight) => change({ weight, ...(!draft.manual && { warmup: inferWarmup({ ...draft.suggested, weight }) }) })} />
      <Stepper label="reps" value={draft.reps} step={1} min={1} onChange={(reps) => change({ reps })} />
      <WarmupToggle on={draft.warmup} onChange={(warmup) => change({ warmup, manual: true })} />
      <button
        type="button"
        class="btn primary huge log"
        onClick={() => {
          primeAudio();
          if (onLog()) navigator.vibrate?.(30);
        }}
      >
        <span>{draft.warmup ? "Log warm-up" : `Log set ${number}`}</span>
      </button>
    </>
  );
}

/** The time, for something that counts it. */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

/** The heart rate that Apple Watch measures, in the app for iPhone while the watch records the workout. */
function Pulse() {
  const { health } = useApp();
  const { watch } = useChanges(health ?? STILL);
  if (watch.state !== "yes" || watch.heartRate === undefined) return null;
  return (
    <span class="pulse num" aria-label={`Heart rate ${Math.round(watch.heartRate)}`}>
      ♥ {Math.round(watch.heartRate)}
    </span>
  );
}

/** Stands in where there's no Apple Watch to hear from. */
const STILL = { watch: { state: "no" } as Watch, subscribe: () => () => {} };

function Elapsed({ since }: { since: number }) {
  return <span class="num">{fmtDuration(Math.max(0, useNow() - since))}</span>;
}

/**
 * How long ago the last set was, and how long to rest after it. It's there
 * before the first set too, so that nothing moves when that is logged. For a
 * while after a set is logged or deleted it says so and offers to undo it, up
 * here where no thumb comes by accident.
 */
function Rest({ last }: { last: WorkoutSet | undefined }) {
  const { training } = useApp();
  const [target, setTarget] = useState(restTarget);
  const now = useNow();
  const since = Math.max(0, now - (last?.at ?? -Infinity));
  const idle = since > REST_IDLE_AFTER;
  const said = training.saying(now);
  // What holds it: a pointer or a finger on it, or the keyboard in it. Not a pointer that was there before it came.
  const on = useRef({ pointer: false, focus: false, said });
  if (on.current.said !== said) on.current = { pointer: false, focus: false, said };
  const hold = (by: { pointer?: boolean; focus?: boolean }) => {
    Object.assign(on.current, by);
    training.hold(on.current.pointer || on.current.focus);
  };
  const adjust = (by: number) => {
    adjustRest(training, by);
    setTarget(restTarget());
  };
  const part = idle ? 0 : since / (target * 1000);
  return (
    <section
      class={idle ? "rest idle" : part >= 1 ? "rest ready" : "rest"}
      onPointerMove={() => on.current.pointer || hold({ pointer: true })}
      onPointerDown={() => on.current.pointer || hold({ pointer: true })}
      onPointerLeave={() => hold({ pointer: false })}
    >
      <div class="rest-fill" style={{ width: `${Math.min(100, part * 100)}%` }} />
      {said ? (
        <>
          <span class="rest-said" role="status">
            <span class="rest-label">{said.what}</span> <span class="cut">{said.set}</span>
          </span>
          <button type="button" class="rest-undo" onClick={() => training.unsay()} onFocus={() => hold({ focus: true })} onBlur={() => hold({ focus: false })}>
            Undo
          </button>
        </>
      ) : (
        <>
          <span class="rest-label">Rest</span>
          <span class="rest-time num">{fmtClock(idle ? 0 : since)}</span>
        </>
      )}
      <div class="rest-goal">
        <button type="button" aria-label="Shorter rest" onClick={() => adjust(-REST_STEP)}>
          −
        </button>
        <span class="num">{fmtClock(target * 1000)}</span>
        <button type="button" aria-label="Longer rest" onClick={() => adjust(REST_STEP)}>
          +
        </button>
      </div>
    </section>
  );
}
