import { above, goBack, goUp, navigate } from "platform/ui/router.tsx";
import { deleteWorkout } from "../log/edits.ts";
import { cleanName, exerciseOrder, fmtDay, fmtDuration, prSetIds, summarize } from "../log/logic.ts";
import type { Session } from "../log/types.ts";
import { useWorkoutActions } from "../ui/actions.ts";
import { addToWorkoutPath, workoutPath } from "../ui/address.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { timeValue } from "../ui/format.ts";
import { ExercisePicker } from "../ui/picker.tsx";
import { AddSet, Header, plural, SetChip } from "../ui/widgets.tsx";
import { useExerciseGroups, useRoutines } from "./Routines.tsx";
import { When } from "./Workouts.tsx";

/** One workout, on a phone. */
export function PastWorkout({ session }: { session: Session }) {
  const { log, toast, show } = useApp();
  const training = useTraining();
  const actions = useWorkoutActions();
  const routines = useRoutines();
  const prs = prSetIds(training.sets());
  const groups = summarize(training.sets(), session.id);
  const count = groups.reduce((n, g) => n + g.sets.length, 0);
  const open = !session.endedAt;
  const up = above("/session", "/", "/overview", "/exercises/:id");
  const remove = () => {
    const { undo } = open ? training.discard(session) : deleteWorkout(log, session);
    goUp(up);
    toast("Workout deleted", undo);
  };
  return (
    <main class="view session">
      <Header title={fmtDay(session.startedAt)} back={up} />
      <p class="stats num">
        {[open && "In progress", training.routineName(session), open && `started ${timeValue(session.startedAt)}`, open && fmtDuration(Date.now() - session.startedAt), plural(count, "set")]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {!open && <When session={session} />}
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
            {!open && (
              <button type="button" class="chip add" aria-label={`Add a set of ${training.nameOf(g.exerciseId)}`} onClick={() => show(<AddSet session={session} name={training.nameOf(g.exerciseId)} />)}>
                + Set
              </button>
            )}
          </div>
        </section>
      ))}
      {!open && (
        <button type="button" class="btn" onClick={() => navigate(addToWorkoutPath(session.id))}>
          Add exercise
        </button>
      )}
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

/** Choosing an exercise that was done in an earlier workout, and its first set. */
export function AddToWorkout({ session }: { session: Session }) {
  const { show } = useApp();
  const training = useTraining();
  const { groups } = useExerciseGroups();
  const done = new Set(exerciseOrder(training.sets(), session.id));
  const back = workoutPath(session.id);
  return (
    <ExercisePicker
      title="Add exercise"
      back={back}
      groups={groups}
      onPick={(name) => show(<AddSet session={session} name={cleanName(name)} onAdded={() => goBack(back)} />)}
      hint={(id) => (done.has(id) ? "✓" : "")}
    />
  );
}
