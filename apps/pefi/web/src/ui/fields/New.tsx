// Making something new: a short form in a sheet, with only what a thing needs
// to exist. Everything else is edited in place afterwards, where each field
// saves by itself. The form's fields are the same ones, bound to a draft
// instead of a stored row.
import type { ComponentChildren } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";
import { Sheet } from "../widgets.tsx";
import { FormContext, type Form } from "./base.tsx";

export interface Draft<T extends object> {
  /** What the form holds now. */
  values: T;
  /** The props of the field of a value: `<TextField label="Name" {...draft.field("name")} maxLength={…} />`. */
  field: <K extends keyof T>(name: K) => { value: T[K]; onSave: (value: T[K]) => void };
  /** Changes several values at once. */
  set: (values: Partial<T>) => void;
}

/** The values of a form that isn't saved yet, starting from what a new thing has by default. */
export function useDraft<T extends object>(initial: T): Draft<T> {
  // A ref, as Enter in a field saves the field and sends the form before the next draw.
  const values = useRef(initial);
  const [, draw] = useState(0);
  return useMemo(() => {
    const set = (next: Partial<T>) => {
      values.current = { ...values.current, ...next };
      draw((n) => n + 1);
    };
    return {
      get values() {
        return values.current;
      },
      field: (name) => ({ value: values.current[name], onSave: (value) => set({ [name]: value } as unknown as Partial<T>) }),
      set,
    };
  }, []);
}

/**
 * The sheet that makes something new. Its button is off until `ready` and
 * while a field holds something that can't be read. `onCreate` makes the thing
 * and closes the sheet, usually opening what it made.
 */
export function NewSheet(props: { title: string; action?: string; ready: boolean; onCreate: () => void; onClose: () => void; children: ComponentChildren }) {
  const wrong = useRef(new Set<string>());
  const fields = useRef(new Set<() => boolean>());
  const [, draw] = useState(0);
  const form = useMemo<Form>(
    () => ({
      report: (id, isWrong) => {
        if (isWrong === wrong.current.has(id)) return;
        if (isWrong) wrong.current.add(id);
        else wrong.current.delete(id);
        draw((n) => n + 1);
      },
      join: (commit) => {
        fields.current.add(commit);
        return () => fields.current.delete(commit);
      },
    }),
    [],
  );
  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <form
        class="new-form"
        onSubmit={(e) => {
          e.preventDefault();
          // Every field saves first. One that can't be read says so, and nothing is made.
          const saved = [...fields.current].map((commit) => commit());
          if (props.ready && saved.every(Boolean)) props.onCreate();
        }}
      >
        <FormContext.Provider value={form}>{props.children}</FormContext.Provider>
        <button type="submit" class="primary wide" disabled={!props.ready || wrong.current.size > 0}>
          {props.action ?? "Add"}
        </button>
      </form>
    </Sheet>
  );
}
