import { Link, navigate } from "platform/ui/router.tsx";
import { fmtDay, fmtDuration, fmtSet, summarize } from "../log/logic.ts";
import type { Session } from "../log/types.ts";
import { useWorkoutActions } from "../ui/actions.ts";
import { workoutPath } from "../ui/address.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { exportData, importData } from "../ui/files.ts";
import { SyncLine } from "../ui/frame.tsx";
import { plural } from "../ui/widgets.tsx";

const LATEST = 10; // more than fit on a phone, and the Workouts tab has them all

/** The start of the app on a phone. */
export function Home() {
  const app = useApp();
  const training = useTraining();
  const actions = useWorkoutActions();
  const active = training.active();
  const past = training
    .sessions()
    .filter((s) => s.endedAt)
    .sort((a, b) => b.startedAt - a.startedAt);
  const next = training.suggestions(active?.id).suggested.map(training.nameOf);
  return (
    <main class="view home">
      <h1>Workout</h1>
      {active ? (
        <>
          <button type="button" class="btn primary huge" onClick={actions.resume}>
            Resume workout
            <small>started {fmtDuration(Date.now() - active.startedAt)} ago</small>
          </button>
          <button type="button" class="btn ghost discard" onClick={() => actions.discard(active)}>
            Discard workout
          </button>
          <div class="starts">
            <RoutinesLink />
          </div>
        </>
      ) : (
        <>
          <button type="button" class="btn primary huge" onClick={() => actions.start()}>
            <span class="cut">{training.startLabel()}</span>
            {next.length > 0 && <small>{next.join(" · ")}</small>}
          </button>
          <OtherStarts />
        </>
      )}
      {past.length > 0 ? (
        <>
          <h2>History</h2>
          {past.slice(0, LATEST).map((s) => (
            <PastWorkout key={s.id} session={s} />
          ))}
          {past.length > LATEST && (
            <Link href="/session" class="link more">
              All {past.length.toLocaleString()} workouts
            </Link>
          )}
        </>
      ) : (
        <p class="empty">Your workouts will show up here.</p>
      )}
      <footer class="foot">
        <SyncLine />
        <div class="foot-links">
          <button type="button" class="link" onClick={() => exportData(app)}>
            Export backup
          </button>
          <button type="button" class="link" onClick={() => importData(app)}>
            Import backup
          </button>
        </div>
      </footer>
    </main>
  );
}

/** The way to the routines, whether there's a workout going on or not. */
function RoutinesLink() {
  const training = useTraining();
  return (
    <button type="button" class="link" onClick={() => navigate("/routines")}>
      {training.routines().length ? "Edit routines" : "Plan with routines"}
    </button>
  );
}

function OtherStarts() {
  const training = useTraining();
  const { start } = useWorkoutActions();
  const others = training.otherStarts();
  return (
    <div class="starts">
      {others.length > 0 && <span class="hint">Or start</span>}
      {others.map(({ label, routine }) => (
        <button key={routine?.id ?? ""} type="button" class="chip" onClick={() => start(routine)}>
          <span class="cut">{label}</span>
        </button>
      ))}
      <RoutinesLink />
    </div>
  );
}

function PastWorkout({ session }: { session: Session }) {
  const training = useTraining();
  return (
    <button type="button" class="card" onClick={() => navigate(workoutPath(session.id))}>
      <div class="card-head">
        <strong>{[fmtDay(session.startedAt), training.routineName(session)].filter(Boolean).join(" · ")}</strong>
        <span>{fmtDuration(session.endedAt! - session.startedAt)}</span>
      </div>
      {summarize(training.sets(), session.id).map((g) => (
        <div key={g.exerciseId} class="card-row">
          <span>{training.nameOf(g.exerciseId)}</span>
          <span class="num">
            <small>{plural(g.working || g.sets.length, "set")}</small>
            {fmtSet(g.top)}
          </span>
        </div>
      ))}
    </button>
  );
}
