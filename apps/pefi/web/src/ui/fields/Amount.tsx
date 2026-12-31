import { useRef, useState } from "preact/hooks";
import { useApp } from "../context.tsx";
import { amount as formatAmount, percent as formatPercentage, unit } from "../format.ts";
import { Box, Keys, Shell, SUM_KEYS, useTyped, type FieldProps } from "./base.tsx";
import {
  certaintyOf,
  compose,
  inWords,
  readAmount,
  readNumber,
  readPercent,
  readPercentValue,
  showAmount,
  showNumber,
  showPercent,
  showPercentValue,
  storedValue,
  type Certainty,
} from "./stored.ts";

/** What an amount or a percentage is stored as: text where it may be uncertain, and else a number. */
type Stored = string | number | null;

interface NumberProps<T extends Stored> extends FieldProps<T> {
  /** Whether it may be left empty, which is stored as "" or null. Otherwise nothing typed is 0, as in pefigo. */
  optional?: boolean;
  placeholder?: string;
  /**
   * The longest text the server takes of a value that is stored as text:
   * `maxLength.<type>.<field>` of schema.gen.ts. Every such field has 100
   * today, which it is without this. A value whose stored text would be
   * longer is refused with the reason, as one that can't be read.
   */
  maxLength?: number;
}

/**
 * An amount of money. It takes a number the Swedish or the plain way
 * (1 234,50 or 1234.5) and a sum such as 500+23*1,23, of which the result is
 * kept. A value that is text may also be uncertain: normal(usual; spread) or
 * uniform(lowest; highest), which the button next to it helps to write. A
 * value that is a number is always one number.
 */
export function AmountField<T extends Stored>(props: NumberProps<T> & { /** Other than the economy's. */ currency?: string | undefined }) {
  const economy = useApp().economy;
  const currency = props.currency || economy?.currency || "SEK";
  return (
    <Quantity
      {...props}
      unit={unit(currency)}
      read={(text, asText) => (asText ? readAmount(text, props.optional, props.maxLength) : readNumber(text, props.optional))}
      show={(value) => (typeof value === "string" ? showAmount(value) : showNumber(value))}
      inWords={(n) => formatAmount(n, currency)}
      keys
    />
  );
}

/**
 * A number that counts something other than money, with what it counts after
 * it: 25 days, 1 200,5 shares. It may have decimals, and is read, saved and
 * refused as an amount that is one number, a sum included.
 */
export function NumberField(props: NumberProps<number | null> & { /** What it counts, after the number: days, shares. */ unit: string }) {
  return <Quantity {...props} read={(text) => readNumber(text, props.optional)} show={(value) => showNumber(value as number | null)} inWords={(n) => `${showNumber(n)} ${props.unit}`} keys />;
}

/**
 * A rate, typed as percent and stored as a fraction: 5,5 is 0.055. A value
 * that is text may be uncertain, as a growth rate, and is then typed the same
 * way: normal(7; 15).
 */
export function PercentField<T extends Stored>(props: NumberProps<T>) {
  return (
    <Quantity
      {...props}
      unit="%"
      read={(text, asText) => (asText ? readPercentValue(text, props.optional, props.maxLength) : readPercent(text, props.optional))}
      show={(value) => (typeof value === "string" ? showPercentValue(value) : showPercent(value))}
      inWords={(n) => formatPercentage(n, 2)}
    />
  );
}

function Quantity<T extends Stored>(
  props: NumberProps<T> & {
    unit: string;
    read: (text: string, asText: boolean) => Stored;
    show: (value: Stored) => string;
    inWords: (n: number) => string;
    keys?: boolean;
  },
) {
  const asText = typeof props.value === "string";
  const typed = useTyped<T>(props, props.show, (text) => props.read(text, asText) as T);
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [letters, setLetters] = useState(false);
  const [helping, setHelping] = useState(false);
  const value = asText ? storedValue(props.value as string) : undefined;
  const words = typed.dirty ? undefined : inWords(value, props.inWords);
  return (
    <Shell id={typed.id} label={props.label} error={typed.error} hint={words ?? props.hint} class="field-amount">
      <span class="field-row">
        <Box unit={props.unit}>
          <input
            ref={input}
            {...typed.input}
            inputMode={letters ? "text" : "decimal"}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            enterKeyHint="done"
            placeholder={props.placeholder}
            onKeyDown={typed.onEnter}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              typed.input.onBlur();
            }}
          />
        </Box>
        {asText && !props.disabled && (
          <button type="button" class="field-more" aria-expanded={helping} aria-label={`${props.label}: exact, about or between`} onClick={() => setHelping(!helping)}>
            ±
          </button>
        )}
      </span>
      {props.keys && <Keys shown={focused} keys={SUM_KEYS} input={input} onType={typed.setText} letters={letters} onLetters={() => setLetters(!letters)} />}
      {helping && asText && (
        <Uncertain
          label={props.label}
          unit={props.unit}
          stored={props.value as string}
          show={props.show}
          read={(text) => {
            const stored = props.read(text, true) as string;
            const reason = stored === props.value ? undefined : props.check?.(stored as T);
            if (reason !== undefined) throw new Error(reason);
            return stored;
          }}
          onSave={(stored) => {
            if (stored !== props.value) props.onSave(stored as T);
            setHelping(false);
          }}
        />
      )}
    </Shell>
  );
}

const choices: { is: Certainty; name: string; text: string; first: string; second?: string }[] = [
  { is: "exact", name: "Exact", text: "One number.", first: "Value" },
  { is: "about", name: "About", text: "Usually near one number: two times out of three no further from it than the spread.", first: "Usually", second: "Give or take" },
  { is: "between", name: "Between", text: "Anywhere from the lowest to the highest, each as likely as the other.", first: "Lowest", second: "Highest" },
];

/** Writes normal(…) and uniform(…) for those who don't know them: a choice and two numbers, said in words. */
function Uncertain(props: { label: string; unit: string; stored: string; show: (stored: string) => string; read: (text: string) => string; onSave: (stored: string) => void }) {
  const value = storedValue(props.stored);
  const [certainty, setCertainty] = useState<Certainty>(certaintyOf(value));
  const start = value?.kind === "normal" ? [value.mean, value.stddev] : value?.kind === "uniform" ? [value.min, value.max] : [value?.kind === "fixed" ? value.value : undefined, undefined];
  // The numbers are shown as their field shows them, which for a rate is in percent.
  const shown = (n: number | undefined) => (n === undefined ? "" : props.show(String(n)));
  const [first, setFirst] = useState(shown(start[0]));
  const [second, setSecond] = useState(shown(start[1]));
  const [error, setError] = useState<string>();
  const choice = choices.find((c) => c.is === certainty)!;
  const set = () => {
    try {
      props.onSave(props.read(compose(certainty, first, second)));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    // Not a form of its own: the field may be in one, and Enter would send that.
    <div
      class="field-uncertain"
      role="group"
      aria-label={`${props.label}: how sure`}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        set();
      }}
    >
      <div class="segments" role="group" aria-label="How sure">
        {choices.map((c) => (
          <button key={c.is} type="button" aria-pressed={c.is === certainty} onClick={() => (setCertainty(c.is), setError(undefined))}>
            {c.name}
          </button>
        ))}
      </div>
      <small>{choice.text}</small>
      <div class="field-pair">
        <label>
          <span>{choice.first}</span>
          <Box unit={props.unit}>
            <input value={first} inputMode="decimal" autocomplete="off" onInput={(e) => (setFirst(e.currentTarget.value), setError(undefined))} />
          </Box>
        </label>
        {choice.second && (
          <label>
            <span>{choice.second}</span>
            <Box unit={props.unit}>
              <input value={second} inputMode="decimal" autocomplete="off" onInput={(e) => (setSecond(e.currentTarget.value), setError(undefined))} />
            </Box>
          </label>
        )}
      </div>
      {error !== undefined && (
        <small class="field-error" role="alert">
          {error}
        </small>
      )}
      <button type="button" class="primary" onClick={set}>
        Use this
      </button>
    </div>
  );
}
