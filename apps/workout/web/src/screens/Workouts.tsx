import type { TargetedInputEvent, TargetedKeyboardEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Link, navigate } from "platform/ui/router.tsx";
import { addSet, deleteWorkout, edit, ensureExercise, moveWorkout } from "../log/edits.ts";
import { fmtDay, fmtDuration, fmtSet, fmtWeight, parseNumber, previousSets, prSetIds, sessionSets, summarize, type Summary } from "../log/logic.ts";
import * as S from "../log/stats.ts";
import type { Session, WorkoutSet } from "../log/types.ts";
import { useWorkoutActions } from "../ui/actions.ts";
import { exercisePath, idIn, workoutPath } from "../ui/address.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { date, dateValue, fullDate, int, readStart, timeValue } from "../ui/format.ts";
import { ExerciseNames, Field, FilterList, type Group } from "../ui/lists.tsx";
import { useWide } from "../ui/wide.ts";
import { plural, Sheet } from "../ui/widgets.tsx";
import { useRoutines } from "./Routines.tsx";

/** All workouts, and in wide windows one of them. */
export function Workouts({ id }: { id?: string | undefined }) {
  const { log, show } = useApp();
  const training = useTraining();
  const wide = useWide();
  const newestFirst = [...training.sessions()].sort((a, b) => b.startedAt - a.startedAt);
  const bySession = S.setsBySession(training.sets());
  const prs = prSetIds(training.sets());
  const selected = wide ? (log.get("session", id) ?? newestFirst[0]) : undefined;
  const namesIn = (session: Session) => [...new Set((bySession.get(session.id) ?? []).map((s) => s.exerciseId))].map(training.nameOf);

  const months: Group<Session>[] = [];
  for (const session of newestFirst) {
    const title = date(session.startedAt, { month: "long", year: "numeric" });
    if (months.at(-1)?.title !== title) months.push({ title, items: [] });
    months.at(-1)!.items.push(session);
  }
  const row = (session: Session) => {
    const own = bySession.get(session.id) ?? [];
    const facts = [
      plural(S.workingSets(own).length, "set"),
      S.volume(own) ? `${int(S.volume(own))} kg` : "",
      session.endedAt ? fmtDuration(session.endedAt - session.startedAt) : "In progress",
    ]
      .filter(Boolean)
      .join(" · ");
    // It comes first, as it tells apart what the first exercises don't.
    const routine = training.routineName(session);
    return (
      <Link key={session.id} href={workoutPath(session.id)} class="row" aria-current={session === selected ? "true" : undefined}>
        <span class="row-day">
          <b>{new Date(session.startedAt).getDate()}</b>
          {date(session.startedAt, { weekday: "short" })}
        </span>
        <span class="row-text">
          <span class="row-title">{[routine, namesIn(session).join(", ") || "No sets"].filter(Boolean).join(" · ")}</span>
          <span class="row-facts">{facts}</span>
        </span>
        {own.some((s) => prs.has(s.id)) && <span class="pr-mark">PR</span>}
      </Link>
    );
  };
  const list = (
    <FilterList
      title="Workouts"
      filter="Filter by exercise"
      action={
        wide && (
          <button type="button" class="button small" onClick={() => show(<AddPastWorkout />)}>
            Add past workout
          </button>
        )
      }
      groups={months}
      text={(session) => namesIn(session).join(" ")}
      row={row}
      empty="No workouts yet."
      none="No workout has that exercise."
      selected={selected?.id}
    />
  );
  if (!wide) return <main>{list}</main>;
  const remove = (session: Session) => {
    const i = newestFirst.indexOf(session);
    const neighbour = newestFirst[i + 1] ?? newestFirst[i - 1];
    navigate(neighbour ? workoutPath(neighbour.id) : "/session", { replace: true });
  };
  return (
    <main class="split">
      {list}
      {selected ? <Detail key={selected.id} session={selected} prs={prs} onRemove={remove} /> : <div />}
    </main>
  );
}

/** Puts the cursor in a cell of the tables, once it's there. */
const focus: { cell?: string | undefined; name?: boolean } = {};

function Detail({ session, prs, onRemove }: { session: Session; prs: Set<string>; onRemove: (session: Session) => void }) {
  const { log, toast } = useApp();
  const training = useTraining();
  const actions = useWorkoutActions();
  const routines = useRoutines();
  const own = sessionSets(training.sets(), session.id);
  const open = !session.endedAt;
  return (
    <section class="detail workout-detail" aria-label="Workout">
      <div class="detail-head">
        <h1>{fullDate(session.startedAt)}</h1>
        <div class="actions">
          {open && (
            <button type="button" class="button small" onClick={actions.resume}>
              Open
            </button>
          )}
          {training.canContinue(session) && (
            <button type="button" class="button small" onClick={() => actions.continue(session)}>
              Continue
            </button>
          )}
          {!open && own.length > 0 && !routines.has(session) && (
            <button type="button" class="button small" onClick={() => routines.saveFrom(session)}>
              Save as routine
            </button>
          )}
          <button
            type="button"
            class="button small danger"
            onClick={() => {
              onRemove(session);
              // The one that's going on is also forgotten where the device keeps what isn't logged yet.
              const { undo } = open ? training.discard(session) : deleteWorkout(log, session);
              toast("Workout deleted", () => {
                undo();
                // Back to it, to see that it's there again, unless they have gone elsewhere since.
                if (idIn("/session/:id", location.pathname) || location.pathname === "/session") navigate(workoutPath(session.id), { replace: true });
              });
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {open ? <p class="lead">In progress since {timeValue(session.startedAt)}.</p> : <When session={session} />}
      {summarize(own, session.id).map((g) => (
        <SetTable key={g.exerciseId} session={session} group={g} prs={prs} />
      ))}
      <AddExercise session={session} first={!own.length} />
    </section>
  );
}

/** When a workout was. Saves when a field is left, as a date field reports half-typed years. */
function When({ session }: { session: Session }) {
  const { log, toast } = useApp();
  const training = useTraining();
  const saved = {
    day: dateValue(session.startedAt),
    time: timeValue(session.startedAt),
    length: String(Math.max(1, Math.round((session.endedAt! - session.startedAt) / 60_000))),
  };
  const [typed, setTyped] = useState<Partial<typeof saved>>({});
  const fields = { ...saved, ...typed };
  const save = () => {
    setTyped({});
    if (fields.day === saved.day && fields.time === saved.time && fields.length === saved.length) return;
    const start = fields.day === saved.day && fields.time === saved.time ? session.startedAt : readStart(fields.day, fields.time);
    const minutes = parseNumber(fields.length, { min: 1, max: 24 * 60 });
    if (start === null) return toast("That start time is not in the past");
    if (minutes === null) return;
    toast("Workout time changed", moveWorkout(log, S.moveSession(session, training.sets(), start, start + minutes * 60_000)).undo);
  };
  const field = (name: keyof typeof saved) => ({
    value: fields[name],
    onInput: (e: TargetedInputEvent<HTMLInputElement>) => {
      const { value } = e.currentTarget;
      setTyped((before) => ({ ...before, [name]: value }));
    },
    onBlur: save,
    onKeyDown: (e: TargetedKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") save();
    },
  });
  return (
    <div class="when">
      <Field label="Date">
        <input {...field("day")} type="date" max={dateValue(Date.now())} />
      </Field>
      <Field label="Started">
        <input {...field("time")} type="time" />
      </Field>
      <Field label="Length">
        <span class="unit">
          <input {...field("length")} type="text" inputMode="numeric" class="short" />
          min
        </span>
      </Field>
    </div>
  );
}

function SetTable({ session, group, prs }: { session: Session; group: Summary; prs: Set<string> }) {
  const { log } = useApp();
  const training = useTraining();
  const { exerciseId, sets } = group;
  const matches = S.matchSets(sets, previousSets(training.sessions(), training.sets(), session.id, exerciseId));
  const total = S.volume(sets);
  let n = 0;
  return (
    <section class="sets">
      <div class="section-head">
        <h2>
          <Link href={exercisePath(exerciseId)}>{training.nameOf(exerciseId)}</Link>
        </h2>
        {total > 0 && <span class="quiet num">{int(total)} kg</span>}
      </div>
      <table class="table edit">
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col" class="num">
              kg
            </th>
            <th scope="col" class="num">
              Reps
            </th>
            <th scope="col" class="mid">
              Warm-up
            </th>
            <th scope="col">Last time</th>
            <th scope="col">
              <span class="sr">Record</span>
            </th>
            <th scope="col">
              <span class="sr">Delete</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sets.map((s, i) => (
            <SetRow key={s.id} set={s} label={s.warmup ? "W" : String(++n)} previous={matches[i]} record={prs.has(s.id)} />
          ))}
        </tbody>
      </table>
      <button type="button" class="text-button" onClick={() => (focus.cell = `${addSet(log, session, exerciseId)}:weight`)}>
        Add set
      </button>
    </section>
  );
}

function SetRow({ set, label, previous, record }: { set: WorkoutSet; label: string; previous: WorkoutSet | undefined; record: boolean }) {
  const { log, toast } = useApp();
  const put = (fields: Partial<WorkoutSet>) => log.put("set", { id: set.id, ...fields });
  return (
    <tr class={set.warmup ? "warm" : undefined}>
      <td class="set-no">{label}</td>
      <td class="num">
        <Cell id={`${set.id}:weight`} column="weight" label={`Weight, set ${label}`} text={fmtWeight(set.weight)} limits={{ decimals: 2, max: 999 }} onSave={(weight) => put({ weight })} />
      </td>
      <td class="num">
        <Cell id={`${set.id}:reps`} column="reps" label={`Reps, set ${label}`} text={String(set.reps)} limits={{ min: 1, max: 999 }} onSave={(reps) => put({ reps })} />
      </td>
      <td class="mid">
        <input type="checkbox" checked={set.warmup} aria-label={`Warm-up, set ${label}`} onChange={(e) => put({ warmup: e.currentTarget.checked })} />
      </td>
      <td class="quiet num-left">{previous && fmtSet(previous)}</td>
      <td>{record && <span class="pr-mark">PR</span>}</td>
      <td class="end">
        <button type="button" class="remove" aria-label={`Delete set ${label}`} title="Delete set" onClick={() => toast("Set deleted", edit(log, { remove: [{ type: "set", id: set.id }] }).undo)}>
          ×
        </button>
      </td>
    </tr>
  );
}

/** A number in a table. Up, Down and Enter move between sets, like in a spreadsheet. */
function Cell(props: { id: string; column: string; label: string; text: string; limits: { min?: number; max?: number; decimals?: number }; onSave: (value: number) => void }) {
  const [typed, setTyped] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus.cell !== props.id) return;
    focus.cell = undefined;
    field.current!.focus();
  }, []);
  const save = () => {
    setTyped(undefined);
    if (typed === undefined || typed === props.text) return;
    const value = /^\s*bw\s*$/i.test(typed) ? 0 : parseNumber(typed, props.limits);
    if (value !== null) props.onSave(value);
  };
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    if (e.key === "Escape") {
      setTyped(undefined);
      input.value = props.text;
      return input.select();
    }
    const dir = { ArrowDown: 1, Enter: 1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const cells = [...input.closest(".detail")!.querySelectorAll<HTMLInputElement>(`[data-col="${props.column}"]`)];
    const next = cells[cells.indexOf(input) + dir];
    if (next) next.focus();
    else input.blur();
  };
  return (
    <input
      ref={field}
      class="cell num"
      type="text"
      inputMode={props.limits.decimals ? "decimal" : "numeric"}
      autocomplete="off"
      aria-label={props.label}
      data-col={props.column}
      value={typed ?? props.text}
      onFocus={(e) => e.currentTarget.select()}
      onInput={(e) => setTyped(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={onKeyDown}
    />
  );
}

function AddExercise({ session, first }: { session: Session; first: boolean }) {
  const { log } = useApp();
  const [name, setName] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus.name) field.current!.focus();
    focus.name = false;
  }, []);
  return (
    <form
      class="add-exercise"
      onSubmit={(e) => {
        e.preventDefault();
        setName("");
        const id = ensureExercise(log, name);
        if (id) focus.cell = `${addSet(log, session, id)}:weight`;
      }}
    >
      {first && <p class="quiet">No sets here yet. Add the first exercise:</p>}
      <input
        ref={field}
        type="text"
        list="exercise-names"
        placeholder="Exercise name"
        aria-label="Exercise to add"
        autocomplete="off"
        value={name}
        onInput={(e) => setName(e.currentTarget.value)}
      />
      <button class="button small">Add exercise</button>
      <ExerciseNames id="exercise-names" />
    </form>
  );
}

/** A dialog that adds a workout that wasn't logged when it was done. */
export function AddPastWorkout() {
  const { log, show } = useApp();
  const training = useTraining();
  const [day, setDay] = useState(dateValue(S.addDays(Date.now(), -1)));
  const [time, setTime] = useState("18:00");
  const [length, setLength] = useState("60");
  const [source, setSource] = useState("");
  const [problem, setProblem] = useState(false);
  const bySession = S.setsBySession(training.sets());
  const recent = training
    .sessions()
    .filter((s) => s.endedAt)
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 12);
  const add = () => {
    const startedAt = readStart(day, time);
    setProblem(startedAt === null);
    if (startedAt === null) return;
    show();
    const endedAt = startedAt + (parseNumber(length, { min: 1, max: 24 * 60 }) ?? 60) * 60_000;
    const id = log.put("session", { startedAt, endedAt });
    const from = log.get("session", source);
    if (from) log.putAll(S.copySets(from, training.sets(), { id, startedAt, endedAt }).map((s) => ({ ...s, type: "set" as const })));
    else focus.name = true;
    navigate(workoutPath(id));
  };
  return (
    <Sheet>
      <h2>Add past workout</h2>
      <form
        class="form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div class="when">
          <Field label="Date">
            <input type="date" value={day} max={dateValue(Date.now())} required onInput={(e) => setDay(e.currentTarget.value)} />
          </Field>
          <Field label="Started">
            <input type="time" value={time} required onInput={(e) => setTime(e.currentTarget.value)} />
          </Field>
          <Field label="Length">
            <span class="unit">
              <input type="text" inputMode="numeric" class="short" value={length} onInput={(e) => setLength(e.currentTarget.value)} />
              min
            </span>
          </Field>
        </div>
        <Field label="Copy sets from">
          <select value={source} onChange={(e) => setSource(e.currentTarget.value)}>
            <option value="">Empty</option>
            {recent.map((s) => (
              <option key={s.id} value={s.id}>
                {fmtDay(s.startedAt)}: {[...new Set((bySession.get(s.id) ?? []).map((x) => x.exerciseId))].map(training.nameOf).join(", ")}
              </option>
            ))}
          </select>
        </Field>
        {problem && (
          <p class="problem" role="alert">
            Pick a start time in the past.
          </p>
        )}
        <div class="form-actions">
          <button type="button" class="button" onClick={() => show()}>
            Cancel
          </button>
          <button class="button main">Add workout</button>
        </div>
      </form>
    </Sheet>
  );
}
