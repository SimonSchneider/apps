// Fields for measurements, and a choice between a few things.
import { useState } from "preact/hooks";
import { amount } from "../words.ts";

/** What someone typed as a number, with a comma or a point, or undefined. */
export function readAmount(text: string): number | undefined {
  const clean = text.trim().replace(",", ".").replace("−", "-");
  const n = Number(clean);
  return clean && Number.isFinite(n) ? n : undefined;
}

/** A number in metres, or in another unit. It's saved as it's typed, once it makes sense. */
export function Measure(props: { label: string; value: number; limits: readonly [number, number]; unit?: string; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const [least, most] = props.limits;
  const fits = (n: number | undefined): n is number => n !== undefined && n >= least && n <= most;
  return (
    <label class="field measure">
      <span>{props.label}</span>
      <span class="unit">
        <input
          aria-label={props.label}
          value={draft ?? amount(props.value)}
          inputMode="decimal"
          autocomplete="off"
          aria-invalid={draft !== undefined && !fits(readAmount(draft))}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => {
            const text = e.currentTarget.value;
            setDraft(text);
            const n = readAmount(text);
            if (fits(n) && n !== props.value) props.onChange(n);
          }}
          onBlur={() => setDraft(undefined)}
        />
        <span aria-hidden="true">{props.unit ?? "m"}</span>
      </span>
    </label>
  );
}

/** One of a few, all in view. */
export function Segments<T extends string>(props: { label: string; all: readonly T[]; names: Record<T, string>; value: T; onChange: (value: T) => void }) {
  return (
    <div class="segments" role="group" aria-label={props.label}>
      {props.all.map((one) => (
        <button key={one} type="button" aria-pressed={one === props.value} onClick={() => props.onChange(one)}>
          {props.names[one]}
        </button>
      ))}
    </div>
  );
}

export function Choice<T extends string>(props: { label: string; all: readonly T[]; names: Record<T, string>; value: T; onChange: (value: T) => void }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.currentTarget.value as T)}>
        {props.all.map((one) => (
          <option key={one} value={one}>
            {props.names[one]}
          </option>
        ))}
      </select>
    </label>
  );
}
