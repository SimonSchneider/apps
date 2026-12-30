import { useEffect, useRef, useState } from "preact/hooks";
import { goBack, Link, navigate } from "platform/ui/router.tsx";
import { allExercises, deleteExercise, renameExercise } from "../log/edits.ts";
import { cleanName, exerciseId, fmtDay, fmtSet, fmtWeight } from "../log/logic.ts";
import * as S from "../log/stats.ts";
import type { WorkoutSet } from "../log/types.ts";
import { exercisePath, workoutPath } from "../ui/address.ts";
import { LineChart, type Point } from "../ui/charts.tsx";
import { useApp, useTraining } from "../ui/context.tsx";
import { date, int, kg, shortDate } from "../ui/format.ts";
import { Choice, ExerciseNames, Field, FilterList, useRange } from "../ui/lists.tsx";
import { useWide } from "../ui/wide.ts";
import { Confirm, plural, Sheet } from "../ui/widgets.tsx";

interface Exercise {
  id: string;
  name: string;
  /** Workouts with it, oldest first. */
  history: S.Workout[];
}

/** All exercises, one of them, or both in wide windows. */
export function Exercises({ id }: { id?: string | undefined }) {
  const { log } = useApp();
  const training = useTraining();
  const wide = useWide();
  const newestFirst = [...training.sessions()].sort((a, b) => b.startedAt - a.startedAt);
  const items: Exercise[] = allExercises(log)
    .map((e) => ({ ...e, history: S.exerciseHistory(newestFirst, training.sets(), e.id) }))
    .sort((a, b) => b.history.length - a.history.length || a.name.localeCompare(b.name));
  const asked = items.find((e) => e.id === id);
  if (!wide && asked) {
    return (
      <main>
        <Detail key={asked.id} exercise={asked} />
      </main>
    );
  }
  const selected = wide ? (asked ?? items[0]) : undefined;
  const list = (
    <FilterList
      title="Exercises"
      filter="Filter by name"
      groups={[{ items }]}
      text={(e) => e.name}
      row={(e) => {
        const last = e.history.at(-1);
        return (
          <Link key={e.id} href={exercisePath(e.id)} class="row" aria-current={e === selected ? "true" : undefined}>
            <span class="row-text">
              <span class="row-title">{e.name}</span>
              <span class="row-facts">{last ? `${plural(e.history.length, "workout")} · ${fmtDay(last.at)}` : "Never done"}</span>
            </span>
            {last && <span class="row-value num">{fmtSet(last.top)}</span>}
          </Link>
        );
      }}
      empty="Exercises show up here once you log them."
      none="No exercise with that name."
      selected={selected?.id}
    />
  );
  if (!wide) return <main>{list}</main>;
  return (
    <main class="split">
      {list}
      {selected ? <Detail key={selected.id} exercise={selected} /> : <div />}
    </main>
  );
}

const better = (a: WorkoutSet, b: WorkoutSet) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a);

function Detail({ exercise }: { exercise: Exercise }) {
  const { log, show, toast } = useApp();
  const training = useTraining();
  const wide = useWide();
  const { id, name, history } = exercise;
  const count = training.sets().filter((s) => s.exerciseId === id).length;
  const remove = () => {
    toast(`${name} deleted`, deleteExercise(log, id).undo);
    if (wide) navigate("/exercises", { replace: true });
    else goBack("/exercises");
  };
  const best = history.length ? history.map((e) => e.top).reduce(better) : undefined;
  return (
    <section class="detail" aria-label={name}>
      <div class="detail-head">
        {!wide && (
          <button type="button" class="icon-btn" aria-label="Back" onClick={() => goBack("/exercises")}>
            ‹
          </button>
        )}
        <h1>{name}</h1>
        <div class="actions">
          <button type="button" class="button small" onClick={() => show(<Rename id={id} name={name} count={count} />)}>
            Rename or merge
          </button>
          <button
            type="button"
            class="button small danger"
            onClick={() => (count ? show(<Confirm question={`Delete ${name} and its ${plural(count, "set")}?`} action="Delete exercise" onConfirm={remove} />) : remove())}
          >
            Delete
          </button>
        </div>
      </div>
      {best ? (
        <>
          <p class="lead">
            {plural(history.length, "workout")} since {shortDate(history[0]!.at)}. Best set {fmtSet(best).replaceAll(" ", "\u00a0")}, {shortDate(best.at)}.
          </p>
          <Progress history={history} />
          <div class="columns">
            <History history={history} />
            <BestByReps history={history} />
          </div>
        </>
      ) : (
        <p class="lead">No working sets logged for this exercise yet.</p>
      )}
    </section>
  );
}

type Metric = "top" | "max" | "volume";
const METRICS: Record<Metric, { label: string; value: (w: S.Workout) => number; fmt: (v: number) => string }> = {
  top: { label: "Top set", value: (w) => w.top.weight, fmt: kg },
  max: { label: "Estimated 1RM", value: (w) => w.max, fmt: (v) => `${int(v)} kg` },
  volume: { label: "Volume", value: (w) => w.volume, fmt: (v) => `${int(v)} kg` },
};
const MOST_REPS = { label: "Most reps", value: (w: S.Workout) => w.reps, fmt: (v: number) => plural(v, "rep") };

/** What was chosen last, for as long as the app is open. */
let lastMetric: Metric = "top";

function Progress({ history }: { history: S.Workout[] }) {
  const wide = useWide();
  const { from, choice } = useRange();
  const [metric, setMetric] = useState(lastMetric);
  const body = S.isBodyweight(history);
  const { label, value, fmt } = body ? MOST_REPS : METRICS[metric];
  const points = history
    .filter((w) => w.at >= from)
    .map((w): Point & { sessionId: string } => ({
      at: w.at,
      value: value(w),
      record: w.record,
      sessionId: w.sessionId,
      lines: [
        metric === "top" && !body ? fmtSet(w.top) : fmt(value(w)),
        date(w.at, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
        w.record && "Record",
      ],
    }));
  return (
    <section class="progress">
      <div class="section-head">
        {body ? (
          <h2>{label}</h2>
        ) : (
          <Choice label="Measure" options={(Object.keys(METRICS) as Metric[]).map((key) => [key, METRICS[key].label] as const)} value={metric} onChange={(to) => setMetric((lastMetric = to))} />
        )}
        {choice}
      </div>
      {points.length > 0 ? (
        <LineChart
          points={points}
          label={`${label} per workout, from ${fmt(points[0]!.value)} to ${fmt(points.at(-1)!.value)}. The history table below has every value.`}
          fmt={(v) => v.toLocaleString()}
          height={wide ? 260 : 200}
          onPick={(p) => navigate(workoutPath(p.sessionId))}
        />
      ) : (
        <p class="quiet chart-empty">Not done in this period.</p>
      )}
      {points.some((p) => p.record) && (
        <p class="chart-note quiet">
          <i class="record-dot" />
          Heavier than ever before
        </p>
      )}
    </section>
  );
}

function History({ history }: { history: S.Workout[] }) {
  const body = S.isBodyweight(history);
  return (
    <section>
      <div class="section-head">
        <h2>History</h2>
      </div>
      <table class="table history">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Working sets</th>
            {!body && (
              <th scope="col" class="num">
                Est. 1RM
              </th>
            )}
            {!body && (
              <th scope="col" class="num wide">
                Volume
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {[...history].reverse().map((w) => (
            <tr key={w.sessionId} onClick={(e) => (e.target as Element).closest("a") || navigate(workoutPath(w.sessionId))}>
              <th scope="row">
                <Link href={workoutPath(w.sessionId)}>{shortDate(w.at)}</Link>
              </th>
              <td class="num-left">
                <span class="set-list">
                  {S.groupByWeight(S.workingSets(w.sets)).map((g, i) => (
                    <span key={i}>
                      {fmtWeight(g.weight)} × {g.reps.join(", ")}
                    </span>
                  ))}
                </span>
                {w.record && <span class="pr-mark">PR</span>}
              </td>
              {!body && <td class="num">{int(w.max)}</td>}
              {!body && <td class="num wide">{int(w.volume)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function BestByReps({ history }: { history: S.Workout[] }) {
  const bests = S.bestByReps(history.flatMap((w) => w.sets));
  if (!bests.length) return null;
  return (
    <section>
      <div class="section-head">
        <h2>Heaviest by reps</h2>
      </div>
      <ul class="lines">
        {bests.map(({ reps, set }) => (
          <li key={reps}>
            <Link href={workoutPath(set.sessionId)}>
              <span>
                {reps === 1 ? "Any reps" : `${reps} or more`}
                <small>{shortDate(set.at)}</small>
              </span>
              <span class="num">{kg(set.weight)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Rename({ id, name, count }: { id: string; name: string; count: number }) {
  const { log, show, toast, training } = useApp();
  const [text, setText] = useState(name);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current!.select(), []);
  const next = exerciseId(text);
  const other = next !== id ? log.get("exercise", next) : undefined;
  const rename = () => {
    show();
    const done = renameExercise(log, id, text);
    if (done.id === id) return;
    training.renamed(id, done.id);
    navigate(exercisePath(done.id), { replace: true });
    toast(done.message!, done.undo);
  };
  return (
    <Sheet>
      <h2>Rename {name}</h2>
      <form
        class="form"
        onSubmit={(e) => {
          e.preventDefault();
          rename();
        }}
      >
        <Field label="Name">
          <input ref={field} type="text" value={text} list="rename-names" autocomplete="off" aria-label="Name" onInput={(e) => setText(e.currentTarget.value)} />
        </Field>
        <ExerciseNames id="rename-names" />
        <p class="quiet">
          {other
            ? `${other.name} already exists. ${count === 1 ? "The set" : `All ${plural(count, "set")}`} of ${name} will move into it.`
            : "To merge two exercises, enter the name of the one to keep."}
        </p>
        <div class="form-actions">
          <button type="button" class="button" onClick={() => show()}>
            Cancel
          </button>
          <button class="button main" disabled={next === "ex-" || cleanName(text) === name}>
            {other ? "Merge" : "Rename"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
