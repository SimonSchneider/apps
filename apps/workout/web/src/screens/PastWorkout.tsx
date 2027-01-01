import { useRef } from "preact/hooks";
import { goBack } from "platform/ui/router.tsx";
import { deleteWorkout } from "../log/edits.ts";
import { fmtDay, fmtDuration, prSetIds, summarize } from "../log/logic.ts";
import type { Session } from "../log/types.ts";
import { useWorkoutActions } from "../ui/actions.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { Header, plural, SetChip } from "../ui/widgets.tsx";
import { useRoutines } from "./Routines.tsx";

/** One workout, on a phone. */
export function PastWorkout({ session }: { session: Session }) {
  const { log, toast } = useApp();
  const training = useTraining();
  const actions = useWorkoutActions();
  const routines = useRoutines();
  const prs = prSetIds(training.sets());
  const groups = summarize(training.sets(), session.id);
  const count = groups.reduce((n, g) => n + g.sets.length, 0);
  const open = !session.endedAt;
  const leaving = useRef(false);
  // The workout goes once this screen is left. It has nothing to show for one
  // that isn't there, and the app would say that the page doesn't exist.
  const remove = () => {
    if (leaving.current) return;
    leaving.current = true;
    void goBack("/").then(() => {
      const { undo } = open ? training.discard(session) : deleteWorkout(log, session);
      toast("Workout deleted", undo);
    });
  };
  return (
    <main class="view session">
      <Header title={fmtDay(session.startedAt)} back="/" />
      <p class="stats num">
        {open && "In progress · "}
        {fmtDuration((session.endedAt ?? Date.now()) - session.startedAt)} · {plural(count, "set")}
      </p>
      {open && (
        <button type="button" class="btn primary" onClick={actions.resume}>
          Resume workout
        </button>
      )}
      {groups.map((g) => (
        <section key={g.exerciseId} class="card static">
          <div class="card-head">
            <strong>{training.nameOf(g.exerciseId)}</strong>
          </div>
          <div class="chips">
            {g.sets.map((s, i) => (
              <SetChip key={s.id} set={s} prs={prs} edit={i + 1} />
            ))}
          </div>
        </section>
      ))}
      {training.canContinue(session) && (
        <button type="button" class="btn" onClick={() => actions.continue(session)}>
          Continue this workout
        </button>
      )}
      {session.endedAt && count > 0 && !routines.has(session) && (
        <button type="button" class="btn" onClick={() => routines.saveFrom(session)}>
          Save as routine
        </button>
      )}
      <button type="button" class="btn ghost danger-text" onClick={remove}>
        Delete workout
      </button>
    </main>
  );
}
