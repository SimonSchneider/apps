// What every field is made of: a label, what was typed until it is saved, the
// error next to it, and a hint. A field saves when it is left or Enter is
// pressed, and only if it then holds something else than before. What can't be
// read stays as it was typed, with the reason under it.
import { createContext, type ComponentChildren } from "preact";
import { useContext, useEffect, useId, useRef, useState } from "preact/hooks";
import { useMedia } from "platform/ui/hooks.ts";

/** What every field takes. `value` is as it is stored, and `onSave` gets it the same way, only when it changed. */
export interface FieldProps<T> {
  label: string;
  value: T;
  onSave: (value: T) => void;
  /** Shows the value without a way to change it, as for someone who may only look. */
  disabled?: boolean | undefined;
  /** A line under the field that says what it is for. */
  hint?: ComponentChildren;
  /** Called when the first key is pressed, for whoever wants to know what the value was then. */
  onStart?: (() => void) | undefined;
  /**
   * A reason from outside: a check that needs more than the field knows, such
   * as an end that has to be after its start. It sees the value that is about
   * to be saved, as it would be stored, and gives the reason why it can't be,
   * or nothing. The reason is said like the field's own: what was typed
   * stays, and nothing is stored. In a form that makes something new, it also
   * sees the value the form holds, which isn't saved either.
   */
  check?: ((value: T) => string | undefined) | undefined;
}

/**
 * A form that makes something new, as its fields see it. They tell it which of
 * them hold something that can't be read, and it asks them all to save before
 * it makes the thing. In such a form a field also passes on what is typed with
 * every key, so that the form knows when it has all it needs.
 */
export interface Form {
  report: (id: string, wrong: boolean) => void;
  /** Adds a field's way to save itself, which says whether it could. Returns how to take it away again. */
  join: (commit: () => boolean) => () => void;
}

export const FormContext = createContext<Form | undefined>(undefined);

/** Tells the form around a field, if there is one, whether the field is wrong. */
export function useReport(id: string, wrong: boolean): void {
  const form = useContext(FormContext);
  useEffect(() => {
    form?.report(id, wrong);
    return () => form?.report(id, false);
  }, [wrong]);
}

export interface Typed {
  id: string;
  /** What the field shows: what was typed, or else the stored value. */
  text: string;
  error: string | undefined;
  /** Whether something was typed that isn't saved. */
  dirty: boolean;
  setText: (text: string) => void;
  /** Reads what was typed and saves it if it's new. False if it can't be read. */
  commit: () => boolean;
  /** For the input itself. */
  input: {
    id: string;
    value: string;
    disabled: boolean | undefined;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
    onInput: (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => void;
    onBlur: () => void;
  };
  /** Saves on Enter. Not for where Enter starts a new line. */
  onEnter: (e: KeyboardEvent) => void;
}

/** The state of a field that is typed in. `read` throws for what it can't read, with a message for the person. */
export function useTyped<T>(props: FieldProps<T>, show: (value: T) => string, read: (text: string) => T, same: (a: T, b: T) => boolean = Object.is): Typed {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState<string>();
  // Leaving the field right after Enter must not save twice, before the first has drawn.
  const typed = useRef<string | undefined>(undefined);
  typed.current = draft;
  const form = useContext(FormContext);
  // What a form holds isn't saved yet, so the check from outside sees it from the start.
  const held = form && draft === undefined && error === undefined ? props.check?.(props.value) : undefined;
  const wrong = error ?? held;
  useReport(id, wrong !== undefined);
  /** What was typed as it would be stored. Throws the reason, the field's own or the one from outside, for what can't be. */
  const taken = (text: string): T => {
    const value = read(text);
    const reason = same(value, props.value) ? undefined : props.check?.(value);
    if (reason !== undefined) throw new Error(reason);
    return value;
  };
  const setText = (text: string) => {
    if (typed.current === undefined) props.onStart?.();
    typed.current = text;
    setDraft(text);
    setError(undefined);
    if (!form) return;
    try {
      const value = taken(text);
      if (!same(value, props.value)) props.onSave(value);
    } catch {
      // Said when the field is left.
    }
  };
  const commit = () => {
    const text = typed.current;
    if (text === undefined) return wrong === undefined;
    let value: T;
    try {
      value = taken(text);
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
    typed.current = undefined;
    setDraft(undefined);
    setError(undefined);
    if (!same(value, props.value)) props.onSave(value);
    return true;
  };
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(() => form?.join(() => latest.current()), []);
  const text = draft ?? show(props.value);
  return {
    id,
    text,
    error: wrong,
    dirty: draft !== undefined,
    setText,
    commit,
    input: {
      id,
      value: text,
      disabled: props.disabled,
      "aria-invalid": wrong !== undefined,
      "aria-describedby": wrong !== undefined ? `${id}-error` : props.hint ? `${id}-hint` : undefined,
      onInput: (e) => setText(e.currentTarget.value),
      onBlur: () => void commit(),
    },
    onEnter: (e) => {
      if (e.key === "Enter") void commit();
    },
  };
}

export interface Chosen<T> {
  /** What the field shows: a choice that was refused, until another is made, or else the stored value. */
  value: T;
  /** The reason from outside why the choice isn't saved. */
  error: string | undefined;
  /** Saves a choice if it is new and the check from outside takes it. False if it was refused. */
  save: (value: T) => boolean;
}

/**
 * The state of a field that saves as soon as something is chosen, such as a
 * list or a switch. A choice that the check from outside refuses stays
 * chosen, with the reason under it, and nothing is stored.
 */
export function useChosen<T>(props: Pick<FieldProps<T>, "value" | "onSave" | "check">, same: (a: T, b: T) => boolean = Object.is): Chosen<T> {
  const id = useId();
  const form = useContext(FormContext);
  // The stored value it was refused over: once that is another one, the refusal is old.
  const [refused, setRefused] = useState<{ value: T; reason: string; over: T }>();
  const current = refused && same(refused.over, props.value) ? refused : undefined;
  const error = current?.reason ?? (form ? props.check?.(props.value) : undefined);
  useReport(id, error !== undefined);
  return {
    value: current ? current.value : props.value,
    error,
    save: (value) => {
      if (same(value, props.value)) {
        setRefused(undefined);
        return true;
      }
      const reason = props.check?.(value);
      setRefused(reason === undefined ? undefined : { value, reason, over: props.value });
      if (reason === undefined) props.onSave(value);
      return reason === undefined;
    },
  };
}

/** The reason under a field that has no Shell around it. */
export function Reason(props: { id: string; error: string | undefined }) {
  if (props.error === undefined) return null;
  return (
    <small class="field-error" id={`${props.id}-error`} role="alert">
      {props.error}
    </small>
  );
}

/** The label, the field, and what is said under it. */
export function Shell(props: { id: string; label: string; hint?: ComponentChildren; error?: string | undefined; class?: string; children: ComponentChildren }) {
  return (
    <div class={`field${props.class ? ` ${props.class}` : ""}`}>
      <label for={props.id}>{props.label}</label>
      {props.children}
      {props.error !== undefined && (
        <small class="field-error" id={`${props.id}-error`} role="alert">
          {props.error}
        </small>
      )}
      {props.hint && props.error === undefined && (
        <small class="field-hint" id={`${props.id}-hint`}>
          {props.hint}
        </small>
      )}
    </div>
  );
}

/** An input with what it counts in after it: kr or %. */
export function Box(props: { unit?: string | undefined; children: ComponentChildren }) {
  return (
    <span class="field-box">
      {props.children}
      {props.unit && (
        <span class="field-unit" aria-hidden="true">
          {props.unit}
        </span>
      )}
    </span>
  );
}

/** Whether the device is used by touch, and so types on a keyboard on its screen. */
export const coarse = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)") : undefined;

/** Less than this isn't a keyboard, but a toolbar of the browser coming or going. */
const KEYBOARD = 120;

/**
 * How much of the bottom of the page a phone's keyboard covers, in pixels, or
 * 0 without one, as with a keyboard of keys. What is fixed to the bottom of
 * the page is behind the keyboard, on iOS and on Android alike: only what is
 * seen of the page gets smaller. `on` is whether anyone wants to know now.
 */
export function useKeyboardHeight(on = true): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const seen = window.visualViewport;
    if (!on || !seen) return setHeight(0);
    // Zoomed in, what is seen is smaller for another reason.
    const measure = () => setHeight(seen.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - seen.height - seen.offsetTop));
    measure();
    seen.addEventListener("resize", measure);
    seen.addEventListener("scroll", measure);
    return () => {
      seen.removeEventListener("resize", measure);
      seen.removeEventListener("scroll", measure);
    };
  }, [on]);
  return height;
}

/**
 * A row of keys for what a phone's number pad lacks: the signs of a sum, or a
 * minus. It sits right above the phone's keyboard while its field has the
 * focus, so nothing on the screen moves when it comes and goes, and it covers
 * nothing that the keyboard doesn't. Without a keyboard on the screen it isn't
 * there: a keyboard of keys has the signs. `abc` asks for the keyboard with
 * letters instead.
 */
export function Keys(props: {
  shown: boolean;
  keys: readonly string[];
  input: { current: HTMLInputElement | null };
  onType: (text: string) => void;
  letters?: boolean;
  onLetters?: () => void;
  /** Adds a key that goes on to the next field, which a phone's number pad has no key for. */
  onNext?: (() => void) | undefined;
}) {
  const touch = useMedia(coarse!);
  const bottom = useKeyboardHeight(props.shown && touch);
  const shown = props.shown && touch && bottom > KEYBOARD;
  if (!shown) return null;
  const type = (key: string) => {
    const input = props.input.current;
    if (!input) return;
    input.setRangeText(key, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, "end");
    props.onType(input.value);
  };
  // Not losing the focus keeps the keyboard up, and the field unsaved while it is being typed in.
  const stay = (e: Event) => e.preventDefault();
  return (
    <span class="field-keys" role="group" aria-label="Signs" style={{ bottom: `${bottom}px` }}>
      {props.keys.map((key) => (
        <button key={key} type="button" tabIndex={-1} aria-label={names[key] ?? key} onPointerDown={stay} onClick={() => type(typedAs[key] ?? key)}>
          {key}
        </button>
      ))}
      {props.onLetters && (
        <button type="button" tabIndex={-1} aria-pressed={props.letters ?? false} aria-label="Keyboard with letters" onPointerDown={stay} onClick={props.onLetters}>
          abc
        </button>
      )}
      {props.onNext && (
        <button type="button" class="primary field-key-next" tabIndex={-1} onPointerDown={stay} onClick={props.onNext}>
          Next
        </button>
      )}
    </span>
  );
}

const names: Record<string, string> = { "+": "plus", "\u2212": "minus", "×": "times", "÷": "divided by", "(": "opening parenthesis", ")": "closing parenthesis" };
const typedAs: Record<string, string> = { "\u2212": "-", "×": "*", "÷": "/" };

/** The keys of a sum. */
export const SUM_KEYS = ["+", "\u2212", "×", "÷", "(", ")"] as const;
/** The keys of days before or after. */
export const SIGN_KEYS = ["+", "\u2212"] as const;
