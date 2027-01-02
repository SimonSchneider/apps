import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { AccountLink } from "platform/ui/account.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { BackLink } from "platform/ui/router.tsx";
import { addSet, edit, ensureExercise, likeLast, type Lifted } from "../log/edits.ts";
import { exerciseId, fmtSet, fmtWeight, parseNumber, setsOf, stepValue } from "../log/logic.ts";
import type { Session, WorkoutSet } from "../log/types.ts";
import { useApp, useTraining } from "./context.tsx";
import { useWide } from "./wide.ts";

const WEIGHT_STEP = 2.5;

/** "1 set", "2 sets". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${Math.round(n).toLocaleString()} ${n === 1 ? one : many}`;

/** Names the screen for the browser's tab and history: "Routines · Workout". */
export function useTitle(title: string | undefined): void {
  useEffect(() => {
    if (title) document.title = title === "Workout" ? title : `${title} · Workout`;
  }, [title]);
}

/**
 * The bar at the top of a screen that is opened from another one. Back returns to that one, and leads to
 * `back` if the app was opened here. Without the sidebar, the bar has the way to the account.
 * Its title is the screen's heading and its name. name is for a title that isn't just text.
 */
export function Header(props: { title: ComponentChildren; name?: string; back?: string | undefined; action?: ComponentChildren }) {
  const wide = useWide();
  useTitle(props.name ?? (typeof props.title === "string" ? props.title : undefined));
  return (
    <header class="bar">
      <div class="bar-side">
        {props.back !== undefined && (
          <BackLink href={props.back} class="icon-btn" aria-label="Back">
            ‹
          </BackLink>
        )}
      </div>
      <h1 class="bar-title">{props.title}</h1>
      <div class="bar-side">
        {!wide && <AccountLink class="bar-account" />}
        {props.action}
      </div>
    </header>
  );
}

/** Big − / value / + control. The value can also be typed. zero is what it says for 0 while nobody is typing there. */
export function Stepper(props: { label: string; value: number; step: number; decimals?: number; min?: number; max?: number; zero?: string; onChange: (value: number) => void }) {
  const { label, value, step, decimals = 0, min = 0, max = 999 } = props;
  const [typed, setTyped] = useState<string>();
  const number = String(Math.round(value * 100) / 100);
  const by = (dir: number) => () => {
    setTyped(undefined);
    props.onChange(Math.min(max, Math.max(min, stepValue(value, step, dir))));
  };
  return (
    <div class="stepper">
      <button type="button" class="stepper-btn" aria-label={`Decrease ${label}`} onClick={by(-1)}>
        −
      </button>
      <label class="stepper-mid">
        <input
          class="stepper-value"
          inputMode={decimals ? "decimal" : "numeric"}
          aria-label={label}
          autocomplete="off"
          value={typed ?? (value === 0 && props.zero ? props.zero : number)}
          onFocus={(e) => {
            // The number is what's typed over, also where the field said it in a word.
            e.currentTarget.value = number;
            e.currentTarget.select();
            setTyped(number);
          }}
          onInput={(e) => {
            setTyped(e.currentTarget.value);
            const v = parseNumber(e.currentTarget.value, { min, max, decimals });
            if (v !== null) props.onChange(v);
          }}
          onBlur={() => setTyped(undefined)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <span class="stepper-label">{label}</span>
      </label>
      <button type="button" class="stepper-btn" aria-label={`Increase ${label}`} onClick={by(1)}>
        +
      </button>
    </div>
  );
}

/** The weight of a set. None is bodyweight, and says so as everywhere else. */
export function WeightStepper(props: { value: number; onChange: (value: number) => void }) {
  return <Stepper label="kg" value={props.value} step={WEIGHT_STEP} decimals={2} zero={fmtWeight(0)} onChange={props.onChange} />;
}

export function WarmupToggle(props: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" class="toggle" aria-pressed={props.on} onClick={() => props.onChange(!props.on)}>
      <span class="toggle-dot" />
      Warm-up
    </button>
  );
}

/**
 * A set as it was done. With its number it can be edited. Deleting it shows a
 * message with Undo, unless onDeleted says it another way.
 */
export function SetChip(props: { set: WorkoutSet; prs: Set<string>; edit?: number; onDeleted?: (undo: () => void) => void }) {
  const { show } = useApp();
  const { set, prs, edit: number } = props;
  const look = `chip${set.warmup ? " warm" : ""}${prs.has(set.id) ? " pr" : ""}`;
  if (number === undefined) return <span class={look}>{fmtSet(set)}</span>;
  return (
    <button
      type="button"
      class={look}
      aria-label={`Edit set ${number}: ${fmtSet(set)}${set.warmup ? ", warm-up" : ""}`}
      onClick={() => show(<EditSet set={set} number={number} onDeleted={props.onDeleted} />)}
    >
      {fmtSet(set)}
    </button>
  );
}

function EditSet({ set, number, onDeleted }: { set: WorkoutSet; number: number; onDeleted: ((undo: () => void) => void) | undefined }) {
  const { show, log, toast } = useApp();
  const { nameOf } = useTraining();
  return (
    <SetSheet title={`${nameOf(set.exerciseId)}, set ${number}`} set={set} action="Save" onSave={(lifted) => log.put("set", { id: set.id, ...lifted })}>
      <button
        type="button"
        class="btn danger"
        onClick={() => {
          show();
          const { undo } = edit(log, { remove: [{ type: "set", id: set.id }] });
          if (onDeleted) onDeleted(undo);
          else toast("Set deleted", undo);
        }}
      >
        Delete set
      </button>
    </SetSheet>
  );
}

/** Adds a set to an earlier workout. An exercise that's new is only made with its first set. */
export function AddSet({ session, name, onAdded }: { session: Session; name: string; onAdded?: () => void }) {
  const { log } = useApp();
  const id = exerciseId(name);
  const number = setsOf(log.all("set"), session.id, id).length + 1;
  const save = (lifted: Lifted) => {
    ensureExercise(log, name);
    addSet(log, session, id, lifted);
    onAdded?.();
  };
  return <SetSheet title={`${name}, set ${number}`} set={likeLast(log, session, id)} action="Add set" onSave={save} />;
}

function SetSheet(props: { title: string; set: Lifted; action: string; onSave: (lifted: Lifted) => void; children?: ComponentChildren }) {
  const { show } = useApp();
  const [{ weight, reps, warmup }, setFields] = useState(props.set);
  const change = (fields: Partial<Lifted>) => setFields((before) => ({ ...before, ...fields }));
  return (
    <Sheet>
      <h2>{props.title}</h2>
      <WeightStepper value={weight} onChange={(v) => change({ weight: v })} />
      <Stepper label="reps" value={reps} step={1} min={1} onChange={(v) => change({ reps: v })} />
      <WarmupToggle on={warmup} onChange={(v) => change({ warmup: v })} />
      <button
        type="button"
        class="btn primary"
        onClick={() => {
          show();
          props.onSave({ weight, reps, warmup });
        }}
      >
        {props.action}
      </button>
      {props.children}
      <button type="button" class="btn ghost" onClick={() => show()}>
        Cancel
      </button>
    </Sheet>
  );
}

/** A dialog, at the bottom of a phone. Show it with show() from useApp. */
export function Sheet(props: { children: ComponentChildren }) {
  const { show } = useApp();
  return <Dialog onClose={() => show()}>{props.children}</Dialog>;
}

/** Asks before something that can't be undone. */
export function ConfirmDialog(props: { title: string; text?: string | undefined; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog onClose={props.onClose}>
      <h2>{props.title}</h2>
      {props.text && <p>{props.text}</p>}
      <button type="button" class="btn danger" onClick={props.onConfirm}>
        {props.action}
      </button>
      {/* The keyboard starts here, so that Enter doesn't do what can't be undone. */}
      <button type="button" class="btn ghost" autofocus onClick={props.onClose}>
        Cancel
      </button>
    </Dialog>
  );
}
