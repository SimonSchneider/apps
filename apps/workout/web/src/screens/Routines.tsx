// Routines are optional. Without any, the app works out by itself what is due,
// and all there is to see here is a way to make one. Every edit is saved as it's
// made, so there is nothing to lose by leaving. A new routine is saved with its
// first exercise.
import { useEffect, useRef, useState } from "preact/hooks";
import { goBack, goUp, Link, navigate } from "platform/ui/router.tsx";
import { ensureExercise } from "../log/edits.ts";
import { cleanName, defaultRoutineName, exerciseId, exerciseOrder, sortRoutines, suggestExercises } from "../log/logic.ts";
import type { Routine, Session } from "../log/types.ts";
import { routinePath } from "../ui/address.ts";
import { useApp, useTraining } from "../ui/context.tsx";
import { COMMON, ExercisePicker, type Group } from "../ui/picker.tsx";
import { Header } from "../ui/widgets.tsx";

const without = (exercise: string) => (list: string[]) => list.filter((x) => x !== exercise);

/** Moves an exercise one place up (-1) or down (1). */
const moved = (exercise: string, dir: number) => (list: string[]) => {
  const out = without(exercise)(list);
  out.splice(Math.max(0, list.indexOf(exercise) + dir), 0, exercise);
  return out;
};

/** What can be done with routines. */
export function useRoutines() {
  const { log, toast } = useApp();
  const training = useTraining();

  /** The routine with this id, or a blank one that can be saved. */
  const load = (id: string): Pick<Routine, "name" | "exercises"> =>
    log.get("routine", id) ?? { name: training.newRoutine?.id === id ? training.newRoutine.name : "", exercises: [] };

  const change = (id: string, to: (exercises: string[]) => string[]) => {
    const { name, exercises } = load(id);
    log.put("routine", {
      id,
      name: cleanName(name) || defaultRoutineName(training.routines()),
      exercises: to(exercises),
      ...(!log.get("routine", id) && { createdAt: Date.now() }),
    });
  };

  /** Opens a routine with its name ready to be typed over. */
  const openToName = (id: string) => {
    training.naming = id;
    navigate(routinePath(id));
  };

  return {
    load,
    change,
    create: () => openToName(crypto.randomUUID()),
    rename(id: string, text: string): void {
      if (!log.get("routine", id)) training.newRoutine = { id, name: text };
      else if (cleanName(text)) log.put("routine", { id, name: cleanName(text) });
    },
    /** Takes an exercise out of a routine. Undo puts the list back as it was. */
    take(id: string, exercise: string): void {
      const { exercises } = load(id);
      change(id, without(exercise));
      toast(`${training.nameOf(exercise)} removed`, () => log.get("routine", id) && log.put("routine", { id, exercises }));
    },
    remove(routine: Routine): void {
      log.remove([routine.id]);
      goUp("/routines");
      toast(`${routine.name} deleted`, () => log.put("routine", routine));
    },
    saveFrom(session: Session): void {
      const id = crypto.randomUUID();
      change(id, () => exerciseOrder(training.sets(), session.id));
      openToName(id);
    },
    /** Whether there's a routine already with exactly the exercises of this workout. */
    has(session: Session): boolean {
      const done = exerciseOrder(training.sets(), session.id).join();
      return training.routines().some((r) => r.exercises.join() === done);
    },
  };
}

export function Routines() {
  const training = useTraining();
  const { create } = useRoutines();
  const due = training.due();
  return (
    <main>
      <section class="list all-routines" aria-label="Routines">
        <div class="list-head">
          <div class="section-head">
            <h1>Routines</h1>
            <button type="button" class="button small" onClick={create}>
              New routine
            </button>
          </div>
        </div>
        {sortRoutines(training.routines()).map((r) => (
          <Link key={r.id} href={routinePath(r.id)} class="row">
            <span class="row-text">
              <span class="row-title">{r.name}</span>
              <span class="row-facts">{r.exercises.map(training.nameOf).join(" · ") || "No exercises yet"}</span>
            </span>
            {r.id === due?.id && <span class="row-value">Up next</span>}
          </Link>
        ))}
        <p class="none quiet">
          A routine is a list of exercises in the order you do them. The one you did longest ago is offered next. You can also open a workout you did and save it as a routine.
        </p>
      </section>
    </main>
  );
}

export function EditRoutine({ id }: { id: string }) {
  const training = useTraining();
  const routines = useRoutines();
  const saved = training.log.get("routine", id);
  const { name, exercises } = routines.load(id);
  return (
    <main class="view routines">
      <Header title={saved ? "Routine" : "New routine"} back="/routines" />
      <RoutineName id={id} name={name} />
      {exercises.length > 0 && (
        <ol class="plan">
          {exercises.map((exercise, i) => {
            const of = training.nameOf(exercise);
            const tool = (text: string, label: string, disabled: boolean, run: () => void) => (
              <button type="button" class="tool" aria-label={label} disabled={disabled} onClick={run}>
                {text}
              </button>
            );
            return (
              <li key={exercise}>
                <span class="plan-name">{of}</span>
                {tool("↑", `Move ${of} up`, i === 0, () => routines.change(id, moved(exercise, -1)))}
                {tool("↓", `Move ${of} down`, i === exercises.length - 1, () => routines.change(id, moved(exercise, 1)))}
                {tool("×", `Remove ${of}`, false, () => routines.take(id, exercise))}
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" class="btn" onClick={() => navigate(`${routinePath(id)}/add`)}>
        Add exercises
      </button>
      {saved ? (
        <button type="button" class="btn ghost danger-text" onClick={() => routines.remove(saved)}>
          Delete routine
        </button>
      ) : (
        <p class="hint">It is saved once it has an exercise.</p>
      )}
    </main>
  );
}

/** Saves while typing. */
function RoutineName({ id, name }: { id: string; name: string }) {
  const { training } = useApp();
  const { rename } = useRoutines();
  const [typed, setTyped] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (training.naming === id) field.current!.select();
    training.naming = undefined;
  }, [id]);
  return (
    <input
      ref={field}
      class="search routine-name"
      type="text"
      placeholder="Name, such as Push"
      aria-label="Routine name"
      autocomplete="off"
      maxLength={60}
      enterKeyHint="done"
      value={typed ?? name}
      onInput={(e) => {
        setTyped(e.currentTarget.value);
        rename(id, e.currentTarget.value);
      }}
      onBlur={() => setTyped(undefined)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** Every exercise to choose from. Last used first, and kept still while tapping through them. */
export function useExerciseGroups() {
  const training = useTraining();
  const [groups, setGroups] = useState((): Group[] => {
    const { recent, more } = suggestExercises({ sessions: [], sets: training.sets(), exercises: training.exercises() });
    return [
      ["Your exercises", recent.map((exercise) => ({ id: exercise, name: training.nameOf(exercise) }))],
      [recent.length ? "More" : COMMON, more.map((name) => ({ id: exerciseId(name), name }))],
    ];
  });
  return { groups, setGroups };
}

export function AddToRoutine({ id }: { id: string }) {
  const { log } = useApp();
  const routines = useRoutines();
  const { exercises } = routines.load(id);
  const { groups, setGroups } = useExerciseGroups();
  const done = () => goBack(routinePath(id));
  const toggle = (name: string) => {
    const exercise = ensureExercise(log, name);
    if (!exercise) return;
    if (!groups.some(([, items]) => items.some((it) => it.id === exercise))) {
      const [[title, items], ...rest] = groups as [Group, ...Group[]];
      setGroups([[title, [{ id: exercise, name: cleanName(name) }, ...items]], ...rest]);
    }
    routines.change(id, (list) => (list.includes(exercise) ? without(exercise)(list) : [...list, exercise]));
  };
  return (
    <ExercisePicker
      title="Add exercises"
      back={routinePath(id)}
      action={
        <button type="button" class="bar-action" onClick={done}>
          Done
        </button>
      }
      groups={groups}
      onPick={toggle}
      picked={(exercise) => exercises.includes(exercise)}
      hint={(exercise) => (exercises.includes(exercise) ? `✓ ${exercises.indexOf(exercise) + 1}` : "")}
    />
  );
}
