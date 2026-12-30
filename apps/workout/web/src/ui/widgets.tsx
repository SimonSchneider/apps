import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { useDragToClose } from "platform/ui/dismiss.ts";
import { fmtSet, parseNumber, stepValue } from "../log/logic.ts";
import type { WorkoutSet } from "../log/types.ts";
import { useApp, useTraining, type Toast } from "./context.tsx";

export const WEIGHT_STEP = 2.5;

/** "1 set", "2 sets". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${Math.round(n).toLocaleString()} ${n === 1 ? one : many}`;

/** The bar at the top of a screen that is opened from another one. */
export function Header(props: { title: ComponentChildren; onBack: () => void; action?: ComponentChildren }) {
  return (
    <header class="bar">
      <button type="button" class="icon-btn" aria-label="Back" onClick={props.onBack}>
        ‹
      </button>
      <div class="bar-title">{props.title}</div>
      {props.action ?? <span class="bar-spacer" />}
    </header>
  );
}

/** Big − / value / + control. The value can also be typed. */
export function Stepper(props: { label: string; value: number; step: number; decimals?: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const { label, value, step, decimals = 0, min = 0, max = 999 } = props;
  const [typed, setTyped] = useState<string>();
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
          value={typed ?? String(Math.round(value * 100) / 100)}
          onFocus={(e) => e.currentTarget.select()}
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

export function WarmupToggle(props: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" class="toggle" aria-pressed={props.on} onClick={() => props.onChange(!props.on)}>
      <span class="toggle-dot" />
      Warm-up
    </button>
  );
}

/** A set as it was done. With its number it can be edited. */
export function SetChip(props: { set: WorkoutSet; prs: Set<string>; edit?: number }) {
  const { show } = useApp();
  const { set, prs, edit } = props;
  const look = `chip${set.warmup ? " warm" : ""}${prs.has(set.id) ? " pr" : ""}`;
  if (edit === undefined) return <span class={look}>{fmtSet(set)}</span>;
  return (
    <button type="button" class={look} aria-label={`Edit set ${edit}: ${fmtSet(set)}${set.warmup ? ", warm-up" : ""}`} onClick={() => show(<EditSet set={set} />)}>
      {fmtSet(set)}
    </button>
  );
}

function EditSet({ set }: { set: WorkoutSet }) {
  const { show, log } = useApp();
  const { nameOf } = useTraining();
  const [{ weight, reps, warmup }, setFields] = useState(set);
  const change = (fields: Partial<WorkoutSet>) => setFields((before) => ({ ...before, ...fields }));
  return (
    <Sheet>
      <h2>{nameOf(set.exerciseId)}</h2>
      <Stepper label="kg" value={weight} step={WEIGHT_STEP} decimals={2} onChange={(v) => change({ weight: v })} />
      <Stepper label="reps" value={reps} step={1} min={1} onChange={(v) => change({ reps: v })} />
      <WarmupToggle on={warmup} onChange={(v) => change({ warmup: v })} />
      <button
        type="button"
        class="btn primary"
        onClick={() => {
          show();
          log.put("set", { id: set.id, weight, reps, warmup });
        }}
      >
        Save
      </button>
      <button
        type="button"
        class="btn danger"
        onClick={() => {
          show();
          log.remove([set.id]);
        }}
      >
        Delete set
      </button>
      <button type="button" class="btn ghost" onClick={() => show()}>
        Cancel
      </button>
    </Sheet>
  );
}

/** A dialog, at the bottom of a phone. Show it with show() from useApp. */
export function Sheet(props: { children: ComponentChildren }) {
  const { show } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  useDragToClose(ref, () => show());
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog ref={ref} class="sheet" onClose={() => show()} onClick={(e) => e.target === ref.current && show()}>
      {props.children}
    </dialog>
  );
}

export function Confirm(props: { question: string; text?: string; action: string; onConfirm: () => void }) {
  const { show } = useApp();
  return (
    <Sheet>
      <h2>{props.question}</h2>
      {props.text && <p>{props.text}</p>}
      <button
        type="button"
        class="btn danger"
        onClick={() => {
          show();
          props.onConfirm();
        }}
      >
        {props.action}
      </button>
      <button type="button" class="btn ghost" onClick={() => show()}>
        Cancel
      </button>
    </Sheet>
  );
}

export function ToastView(props: { toast: Toast; onClose: () => void }) {
  const { text, undo } = props.toast;
  return (
    <div class="toast" role="status">
      {text}
      {undo && (
        <button
          type="button"
          class="toast-action"
          onClick={() => {
            props.onClose();
            undo();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}
