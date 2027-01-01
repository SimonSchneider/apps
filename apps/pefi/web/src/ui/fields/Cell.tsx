// An amount in a row of a list or a cell of a table: the amount field without
// its label and its help, which twenty of them next to each other have no room
// for. What is typed, read and stored is the same as in AmountField.
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { useMedia } from "platform/ui/hooks.ts";
import { coarse, Keys, SUM_KEYS, useTyped } from "./base.tsx";
import { restingAmount } from "./said.ts";
import { readAmount, showAmount } from "./stored.ts";

/** The compact field that someone is typing in, for keys that stand somewhere else. */
interface Typing {
  input: { current: HTMLInputElement | null };
  setText: (text: string) => void;
  /** Saves and goes to the next field. */
  next: () => void;
}

/** Where the keys of several compact fields are, when a screen keeps them in a bar of its own: see `useCellKeys`. */
export interface CellKeys {
  /** The keys, to draw where they go: the signs that a number pad lacks, and Next. Nothing while no field is typed in, and without a touch screen. */
  row: ComponentChildren;
  /** Whether one of the fields is being typed in. */
  typing: boolean;
  /** For AmountCell: whether the keyboard has letters, which stays so from field to field. */
  letters: boolean;
  /** For AmountCell: says which field is typed in. */
  editing: (typing: Typing | undefined) => void;
}

// Not losing the focus keeps the keyboard up, and the field unsaved while it is being typed in.
const stay = (e: Event) => e.preventDefault();

/**
 * For a screen whose compact fields share a bar at the bottom, such as the
 * check-in's total: pass what this gives to every AmountCell as `keys`, and
 * draw its `row` in the bar. The fields then draw no keys of their own.
 */
export function useCellKeys(): CellKeys {
  const [typing, setTyping] = useState<Typing>();
  const [letters, setLetters] = useState(false);
  const byTouch = useMedia(coarse!);
  const row = typing && byTouch && (
    <div class="field-cell-keys">
      <Keys shown keys={SUM_KEYS} input={typing.input} onType={typing.setText} letters={letters} onLetters={() => setLetters(!letters)} />
      <button type="button" class="primary" tabIndex={-1} onPointerDown={stay} onClick={typing.next}>
        Next
      </button>
    </div>
  );
  return { row, typing: typing !== undefined, letters, editing: setTyping };
}

export interface AmountCellProps {
  /** What it is, for screen readers, as nothing stands above it: the account and the day. */
  label: string;
  /** The amount as it is stored: text that may be uncertain, or "" for none. */
  value: string;
  /** Gets the amount as it is stored now, only when it changed. */
  onSave: (value: string) => void;
  /** A reason from outside, as every field's: see FieldProps. */
  check?: ((value: string) => string | undefined) | undefined;
  disabled?: boolean | undefined;
  /** Whether it may be left empty, which is stored as "". Otherwise nothing typed is 0, as in pefigo. */
  optional?: boolean;
  /** What stands in it while it is empty, such as the last value. */
  placeholder?: string | undefined;
  /** The longest stored text the server takes, as AmountField's. 100 without it. */
  maxLength?: number;
  /**
   * Called with every key, with the value read so far as it would be stored:
   * "" for nothing typed, and null for what can't be read or is refused. Then
   * with undefined once it is saved, and what is stored counts again.
   */
  onTyping?: (value: string | null | undefined) => void;
  /** Whether nothing comes after it, so that the keyboard says Done and not Next. */
  last?: boolean;
  /**
   * Where Enter and the keyboard's Next go after saving. Without it they go to
   * the next compact field on the page, and put the keyboard away after the last.
   */
  onNext?: (from: HTMLInputElement) => void;
  /** Takes the focus when it appears, as a cell of a table that was just chosen. */
  focus?: boolean;
  /** Called when the field is left, with whether what it holds could be saved. */
  onDone?: (saved: boolean) => void;
  /** Of a screen that keeps the keys in a bar of its own: what `useCellKeys` gave. Without it the field has the kit's own row of keys above the keyboard. */
  keys?: CellKeys;
}

/** The next compact field on the page gets the focus, or after the last the keyboard goes away. */
function goOn(from: HTMLInputElement): void {
  const fields = [...document.querySelectorAll<HTMLInputElement>("input[data-cell-field]:not(:disabled)")];
  const next = fields[fields.indexOf(from) + 1];
  if (next) next.focus();
  else from.blur();
}

/**
 * An amount without a label above it, for a row or a cell. While nobody types
 * it shows the amount as a list does, an uncertain one as its mean. With the
 * focus it shows what AmountField would, all of it selected, so that typing
 * replaces it as in a spreadsheet. Enter, or Next on a phone, saves and goes
 * to the next one, and leaving it saves too.
 */
export function AmountCell(props: AmountCellProps) {
  const read = (text: string) => readAmount(text, props.optional, props.maxLength);
  const typed = useTyped<string>({ label: props.label, value: props.value, onSave: props.onSave, disabled: props.disabled, check: props.check }, showAmount, read);
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [ownLetters, setOwnLetters] = useState(false);
  const letters = props.keys ? props.keys.letters : ownLetters;
  // Whether a key was pressed since it got the focus.
  const touched = useRef(false);
  /** The value that the text comes to so far, or null if it comes to none that can be saved. */
  const soFar = (text: string): string | null => {
    try {
      const value = read(text);
      return value !== props.value && props.check?.(value) !== undefined ? null : value;
    } catch {
      return null;
    }
  };
  const setText = (text: string) => {
    touched.current = true;
    typed.setText(text);
    props.onTyping?.(soFar(text));
  };
  const save = (): boolean => {
    const saved = typed.commit();
    if (saved) props.onTyping?.(undefined);
    return saved;
  };
  const next = () => {
    if (save() && input.current) (props.onNext ?? goOn)(input.current);
  };
  // What the keys outside the field call is always this render's.
  const latest = useRef({ setText, next });
  latest.current = { setText, next };
  // Before the next key arrives, so that none goes to what was there before.
  useLayoutEffect(() => {
    if (props.focus) input.current?.focus();
  }, []);
  // Typing replaces what is there, as in a cell of a spreadsheet.
  useLayoutEffect(() => {
    if (focused && document.activeElement === input.current) input.current?.select();
  }, [focused]);
  // An error is brought into sight when it comes: it is under its field, which may be the last thing in sight.
  const error = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (typed.error !== undefined) error.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [typed.error]);
  return (
    <>
      <input
        ref={input}
        class={`field-cell${props.value !== "" && !typed.dirty ? " recorded" : ""}`}
        data-cell-field=""
        id={typed.id}
        value={typed.dirty || focused ? typed.text : restingAmount(props.value)}
        placeholder={props.placeholder}
        disabled={props.disabled}
        aria-label={props.label}
        aria-invalid={typed.error !== undefined}
        aria-describedby={typed.error !== undefined ? `${typed.id}-error` : undefined}
        inputMode={letters ? "text" : "decimal"}
        enterKeyHint={props.last ? "done" : "next"}
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          next();
        }}
        onFocus={(e) => {
          setFocused(true);
          props.keys?.editing({ input, setText: (text) => latest.current.setText(text), next: () => latest.current.next() });
          // A tap puts the cursor where it landed, after this. Then everything is selected again, unless a key was faster.
          touched.current = false;
          const field = e.currentTarget;
          requestAnimationFrame(() => document.activeElement === field && !touched.current && field.select());
        }}
        onBlur={() => {
          setFocused(false);
          props.keys?.editing(undefined);
          // Saved first: without an onDone, its argument would never be worked out.
          const saved = save();
          props.onDone?.(saved);
        }}
      />
      {!props.keys && <Keys shown={focused} keys={SUM_KEYS} input={input} onType={setText} letters={letters} onLetters={() => setOwnLetters(!ownLetters)} onNext={next} />}
      {typed.error !== undefined && (
        <small ref={error} class="field-error field-cell-error" id={`${typed.id}-error`} role="alert">
          {typed.error}
        </small>
      )}
    </>
  );
}
