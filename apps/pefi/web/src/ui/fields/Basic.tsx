import { useId } from "preact/hooks";
import { Box, Reason, Shell, useChosen, useTyped, type FieldProps } from "./base.tsx";
import { readWhole, showWhole, type Whole } from "./stored.ts";

interface TextProps extends FieldProps<string> {
  /** The longest text the server takes: `maxLength.<type>.<field>` of schema.gen.ts. */
  maxLength: number;
  /** Whether it has to hold something. Left empty, it then says so and keeps what was stored. */
  required?: boolean;
  placeholder?: string;
}

function readText(text: string, required: boolean | undefined): string {
  const value = text.trim();
  if (required && value === "") throw new Error("This can’t be empty.");
  return value;
}

/** One line of text, such as a name. */
export function TextField(props: TextProps) {
  const typed = useTyped<string>(props, (value) => value, (text) => readText(text, props.required));
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={props.hint}>
      <input {...typed.input} maxLength={props.maxLength} placeholder={props.placeholder} autocomplete="off" enterKeyHint="done" onKeyDown={typed.onEnter} />
    </Shell>
  );
}

/** Text of several lines. It saves when it is left: Enter starts a new line. */
export function NotesField(props: Omit<TextProps, "required">) {
  const typed = useTyped<string>(props, (value) => value, (text) => text.trimEnd());
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={props.hint}>
      <textarea {...typed.input} maxLength={props.maxLength} placeholder={props.placeholder} rows={Math.min(12, Math.max(3, typed.text.split("\n").length + 1))} />
    </Shell>
  );
}

/** An address on the web. Without http:// or https:// before it, it gets https://. */
function readLink(text: string): string {
  const typed = text.trim();
  if (typed === "") return "";
  const address = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("That isn’t an address, such as https://example.com.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("An address has to start with https:// or http://.");
  return address;
}

/** A link, with a way to follow it once it is saved. */
export function LinkField(props: Omit<TextProps, "required">) {
  const typed = useTyped<string>(props, (value) => value, readLink);
  // Only what readLink would take is a link to follow: an import may have left anything.
  const safe = /^https?:\/\//i.test(props.value);
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={props.hint}>
      <span class="field-row">
        <input {...typed.input} type="url" inputMode="url" maxLength={props.maxLength} placeholder={props.placeholder ?? "https://"} autocomplete="off" autocapitalize="off" spellcheck={false} enterKeyHint="done" onKeyDown={typed.onEnter} />
        {safe && !typed.dirty && (
          <a class="button field-more" href={props.value} target="_blank" rel="noopener noreferrer" aria-label={`${props.label}: open`}>
            Open
          </a>
        )}
      </span>
    </Shell>
  );
}

interface WholeProps extends FieldProps<number | null>, Whole {
  /** What it counts, after the number: days, samples. */
  unit?: string;
  placeholder?: string;
}

/** A whole number, such as a priority or a number of days. With `human` it takes 5k and 2m. */
export function WholeField(props: WholeProps) {
  const typed = useTyped<number | null>(props, showWhole, (text) => readWhole(text, props));
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={props.hint}>
      <Box unit={props.unit}>
        <input {...typed.input} inputMode={props.human ? "text" : props.min !== undefined && props.min >= 0 ? "numeric" : "text"} placeholder={props.placeholder} autocomplete="off" autocapitalize="off" enterKeyHint="done" onKeyDown={typed.onEnter} />
      </Box>
    </Shell>
  );
}

interface SwitchProps extends FieldProps<boolean> {
  /** For a field that says when something is off, such as `disabled`: the switch is then on while the value is false. */
  inverted?: boolean;
}

/** On or off. It saves when it is flipped. A flip that the check from outside refuses flips back, with the reason under it. */
export function Switch(props: SwitchProps) {
  const id = useId();
  const chosen = useChosen(props);
  const on = props.inverted ? !props.value : props.value;
  return (
    <div class="field field-switch">
      {/* The hint describes the switch and isn't part of its name. */}
      <span class="field-switch-text">
        <label for={id}>{props.label}</label>
        {props.hint && <small id={`${id}-hint`}>{props.hint}</small>}
        <Reason id={id} error={chosen.error} />
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={on}
        disabled={props.disabled}
        aria-invalid={chosen.error !== undefined}
        aria-describedby={chosen.error !== undefined ? `${id}-error` : props.hint ? `${id}-hint` : undefined}
        onChange={(e) => {
          const input = e.currentTarget;
          // A switch never shows what isn't stored.
          if (!chosen.save(props.inverted ? !input.checked : input.checked)) input.checked = on;
        }}
      />
    </div>
  );
}
