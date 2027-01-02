import type { ComponentChildren } from "preact";
import { Link, navigate } from "platform/ui/router.tsx";
import { allExercises } from "../log/edits.ts";
import { fmtDay, fmtDuration, fmtSet } from "../log/logic.ts";
import * as S from "../log/stats.ts";
import type { Session, WorkoutSet } from "../log/types.ts";
import { exercisePath, workoutPath } from "../ui/address.ts";
import { Mark, Sparkline } from "../ui/charts.tsx";
import { useWorkoutActions } from "../ui/actions.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { date, signed } from "../ui/format.ts";
import { SyncLine } from "../ui/frame.tsx";
import { useRange } from "../ui/lists.tsx";
import { useWide } from "../ui/wide.ts";
import { plural } from "../ui/widgets.tsx";
import { AddPastWorkout } from "./Workouts.tsx";

interface Logged {
  /** Newest first. */
  sessions: Session[];
  sets: WorkoutSet[];
  now: number;
}

/** Where the app starts. Phones also start and resume workouts here, which wide windows do in the sidebar. */
export function Overview() {
  const { show } = useApp();
  const training = useTraining();
  const wide = useWide();
  const logged: Logged = { sessions: [...training.sessions()].sort((a, b) => b.startedAt - a.startedAt), sets: training.sets(), now: Date.now() };
  if (!logged.sets.length) {
    const later = "Your training calendar and progress on each exercise will build up on this page.";
    return (
      <main class="page">
        <h1>Nothing logged yet</h1>
        <p class="lead">{wide ? `Start a workout here or on your phone, add one you did earlier, or import a backup under Account. ${later}` : `Start a workout, or import a backup under Account. ${later}`}</p>
        {wide ? (
          <button type="button" class="button" onClick={() => show(<AddPastWorkout />)}>
            Add a past workout
          </button>
        ) : (
          <>
            <Start />
            <Next />
            <SyncLine />
          </>
        )}
      </main>
    );
  }
  const week = S.weekSummary(logged.sessions, logged.sets, logged.now);
  const usual = week.usual && Math.round(week.usual * 10) / 10;
  const lead = [
    week.workouts ? `${plural(week.sets, "working set")} in ${fmtDuration(week.time)}.` : "",
    usual ? `You usually train ${usual === 1 ? "once" : `${usual.toLocaleString()} times`} a week.` : "",
  ];
  return (
    <main class="page">
      <h1>{week.workouts ? `${plural(week.workouts, "workout")} this week` : "No workouts yet this week"}</h1>
      <p class="lead">{lead.filter(Boolean).join(" ")}</p>
      {!wide && (
        <>
          <Start />
          <Next />
        </>
      )}
      <Calendar {...logged} />
      <div class="columns">
        <Lifts {...logged} />
        <div>
          {wide && <Next />}
          <Records sets={logged.sets} />
        </div>
      </div>
      {!wide && <SyncLine />}
    </main>
  );
}

/** Starting a workout on a phone, or going on with the one that's open. The sidebar has the same. */
function Start() {
  const training = useTraining();
  const actions = useWorkoutActions();
  const active = training.active();
  const others = training.otherStarts();
  return (
    <div class="start">
      <button type="button" class="btn primary huge" onClick={() => (active ? actions.resume() : actions.start())}>
        <span class="cut">{active ? "Resume workout" : training.startLabel()}</span>
        {active && <small>started {fmtDuration(Date.now() - active.startedAt)} ago</small>}
      </button>
      {active ? (
        <button type="button" class="btn ghost discard" onClick={() => actions.discard(active)}>
          Discard workout
        </button>
      ) : (
        others.length > 0 && (
          <div class="starts">
            <span class="hint">Or start</span>
            {others.map(({ label, routine }) => (
              <button key={routine?.id ?? ""} type="button" class="chip" onClick={() => actions.start(routine)}>
                <span class="cut">{label}</span>
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

function Section(props: { title: string; action?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section>
      <div class="section-head">
        <h2>{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

function Calendar({ sessions, sets, now }: Logged) {
  // A year on wide windows, otherwise as many weeks as there is room for.
  const room = useWide() ? 53 : Math.min(53, Math.max(16, Math.floor((innerWidth - 66) / 17)));
  const weeks = S.calendar(sessions, sets, now, room);
  const days = weeks.flat();
  const most = Math.max(1, ...days.map((d) => d.sets));
  const total = days.reduce((n, d) => n + d.sessionIds.length, 0);

  const cell = (d: S.Day) => {
    if (d.future) return <span key={d.at} class="day future" />;
    if (!d.sessionIds.length) return <span key={d.at} class="day" />;
    const lines = () => [
      plural(d.sets, "working set"),
      date(d.at, { weekday: "long", day: "numeric", month: "long" }),
      d.records > 0 && plural(d.records, "record"),
    ];
    // Mouse shortcuts only: the list of workouts has the same for the keyboard.
    return (
      <Mark
        key={d.at}
        class="day"
        data-level={d.records ? "record" : Math.max(1, Math.ceil((d.sets / most) * 3))}
        href={workoutPath(d.sessionIds[0]!)}
        lines={lines}
        onOpen={() => navigate(workoutPath(d.sessionIds.at(-1)!))}
      />
    );
  };

  const monthOf = (week: S.Day[] | undefined) => week && new Date(week[0]!.at).getMonth();
  const label = (week: S.Day[], i: number) => {
    const fresh = monthOf(week) !== monthOf(weeks[i - 1]);
    // The first column is usually the tail of a month: no room for its name.
    const cut = i === 0 && monthOf(weeks[2]) !== monthOf(week);
    return fresh && !cut && i < weeks.length - 1 ? date(week[0]!.at, { month: "short" }) : "";
  };
  return (
    <section class="calendar-section">
      <div class="section-head">
        <h2>Training days</h2>
        <div class="legend" aria-hidden="true">
          Fewer sets
          {[1, 2, 3].map((n) => (
            <i key={n} class="day" data-level={n} />
          ))}
          more
          <i class="day" data-level="record" />
          with a record
        </div>
      </div>
      <div class="calendar" role="group" aria-label={`${plural(total, "workout")} in the past ${plural(weeks.length, "week")}`}>
        <div class="weekdays" aria-hidden="true">
          {weeks[0]!.map((d, i) => (
            <span key={d.at}>{i % 2 ? "" : date(d.at, { weekday: "short" })}</span>
          ))}
        </div>
        <div class="months" aria-hidden="true">
          {weeks.map((week, i) => (
            <span key={week[0]!.at} class="month">
              {label(week, i)}
            </span>
          ))}
        </div>
        <div class="days">{days.map(cell)}</div>
      </div>
    </section>
  );
}

const MOST_LIFTS = 10;

function Lifts({ sessions, sets, now }: Logged) {
  const { log } = useApp();
  const wide = useWide();
  const { from, choice } = useRange();
  const lifts = allExercises(log)
    .map((e) => {
      const history = S.exerciseHistory(sessions, sets, e.id);
      return { ...e, history, part: history.filter((p) => p.at >= from) };
    })
    .filter((e) => e.part.length)
    .sort((a, b) => b.part.length - a.part.length || b.part.at(-1)!.at - a.part.at(-1)!.at || a.name.localeCompare(b.name));
  if (!lifts.length) {
    return (
      <Section title="Progress" action={choice}>
        <p class="quiet">No workouts in this period.</p>
      </Section>
    );
  }
  const first = Math.min(...lifts.map((e) => e.part[0]!.at));
  return (
    <Section title="Progress" action={choice}>
      <table class="table lifts">
        <thead>
          <tr>
            <th scope="col">Exercise</th>
            <th scope="col">Trend</th>
            <th scope="col" class="num">
              Top set
            </th>
            <th scope="col" class="num">
              Change
            </th>
            <th scope="col" class="end wide">
              Last done
            </th>
          </tr>
        </thead>
        <tbody>
          {lifts.slice(0, MOST_LIFTS).map((e) => {
            const body = S.isBodyweight(e.history);
            // The number an exercise is followed by: weight, or reps for bodyweight.
            const value = (w: S.Workout) => (body ? w.reps : w.top.weight);
            const last = e.part.at(-1)!;
            const diff = value(last) - value(e.part[0]!);
            return (
              <tr key={e.id} onClick={(ev) => (ev.target as Element).closest("a") || navigate(exercisePath(e.id))}>
                <th scope="row">
                  <Link href={exercisePath(e.id)}>{e.name}</Link>
                </th>
                <td>
                  <Sparkline points={e.part.map((p) => ({ at: p.at, value: value(p) }))} from={first} to={now} record={last.record} width={wide ? 150 : 72} />
                </td>
                <td class="num">{fmtSet(last.top)}</td>
                <td class="num">{e.part.length < 2 ? "" : diff ? `${signed(diff)} ${body ? "reps" : "kg"}` : "Same"}</td>
                <td class="quiet end wide">{fmtDay(last.at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {lifts.length > MOST_LIFTS && (
        <button type="button" class="text-button" onClick={() => navigate("/exercises")}>
          All {lifts.length} exercises
        </button>
      )}
    </Section>
  );
}

function Next() {
  const training = useTraining();
  const active = training.active();
  const { suggested } = training.suggestions(active?.id);
  if (!suggested.length) return null;
  const due = training.due();
  return (
    <Section title={active ? "Still to do" : due ? `Next workout: ${due.name}` : "Next workout"}>
      <ul class="lines">
        {suggested.map((id) => {
          const top = S.exerciseHistory(training.sessions(), training.sets(), id).at(-1)?.top;
          return (
            <li key={id}>
              <span>{training.nameOf(id)}</span>
              <span class="num quiet">{top ? fmtSet(top) : ""}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Records({ sets }: { sets: WorkoutSet[] }) {
  const { nameOf } = useTraining();
  const records = S.recordLog(sets).slice(0, 7);
  if (!records.length) return null;
  return (
    <Section title="Latest records">
      <ul class="lines">
        {records.map(({ set, gain }) => (
          <li key={set.id}>
            <Link href={workoutPath(set.sessionId)}>
              <span>
                {nameOf(set.exerciseId)}
                <small>{fmtDay(set.at)}</small>
              </span>
              <span class="num">
                {fmtSet(set)}
                <small>{signed(gain)} kg</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
