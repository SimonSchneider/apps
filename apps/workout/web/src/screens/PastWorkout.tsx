import { goBack } from "platform/ui/router.tsx";
import { deleteWorkout } from "../log/edits.ts";
import { fmtDay, fmtDuration, prSetIds, summarize } from "../log/logic.ts";
import type { Session } from "../log/types.ts";
import { useWorkoutActions } from "../ui/actions.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { Confirm, Header, plural, SetChip } from "../ui/widgets.tsx";
import { useRoutines } from "./Routines.tsx";

/** One workout, on a phone. */
export function PastWorkout({ session }: { session: Session }) {
  const { log, show } = useApp();
  const training = useTraining();
  const actions = useWorkoutActions();
  const routines = useRoutines();
  const prs = prSetIds(training.sets());
  const groups = summarize(training.sets(), session.id);
  const count = groups.reduce((n, g) => n + g.sets.length, 0);
  const remove = () => {
    deleteWorkout(log, session);
    goBack("/");
  };
  return (
    <main class="view session">
      <Header title={fmtDay(session.startedAt)} onBack={() => goBack("/")} />
      <p class="stats num">
        {fmtDuration((session.endedAt ?? Date.now()) - session.startedAt)} · {plural(count, "set")}
      </p>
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
      <button type="button" class="btn ghost danger-text" onClick={() => show(<Confirm question="Delete this workout?" action="Delete workout" onConfirm={remove} />)}>
        Delete workout
      </button>
    </main>
  );
}
