// Fields that choose one of the things an economy has, or one of a few words.
// Each is the device's own list, which is the easiest to use with a thumb and
// with a keyboard, and saves when something is chosen.
import { useId } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { Row } from "platform/sync/store.ts";
import { currencies } from "../../calc/currency.ts";
import { useBook } from "../../model/useBook.ts";
import { shortDate } from "../format.ts";
import { Shell, useChosen, type FieldProps } from "./base.tsx";
import { UNCATEGORIZED } from "./said.ts";

export interface Option<T extends string = string> {
  value: T;
  name: string;
  /** Options with the same group are listed under it. */
  group?: string | undefined;
}

interface ChoiceProps<T extends string> extends FieldProps<T> {
  options: readonly Option<T>[];
}

/** One of a few words, such as monthly or yearly. A stored value that isn't among them is shown as it is. */
export function ChoiceField<T extends string>(props: ChoiceProps<T>) {
  const id = useId();
  const chosen = useChosen(props);
  const known = props.options.some((o) => o.value === props.value);
  return (
    <Shell id={id} label={props.label} hint={props.hint} error={chosen.error}>
      <select
        id={id}
        value={chosen.value}
        disabled={props.disabled}
        aria-invalid={chosen.error !== undefined}
        aria-describedby={chosen.error !== undefined ? `${id}-error` : props.hint ? `${id}-hint` : undefined}
        onChange={(e) => void chosen.save(e.currentTarget.value as T)}
      >
        {!known && <option value={props.value}>{props.value === "" ? "Choose…" : props.value}</option>}
        <Options options={props.options} />
      </select>
    </Shell>
  );
}

function Options(props: { options: readonly Option[] }) {
  const out: ComponentChildren[] = [];
  const groups = new Map<string, Option[]>();
  for (const o of props.options) {
    if (o.group === undefined) out.push(<option key={o.value} value={o.value}>{o.name}</option>);
    else if (groups.has(o.group)) groups.get(o.group)!.push(o);
    else {
      const list = [o];
      groups.set(o.group, list);
      out.push(list);
    }
  }
  return (
    <>
      {out.map((item) => {
        if (!Array.isArray(item)) return item;
        const list = item as Option[];
        return (
          <optgroup key={`group ${list[0]!.group}`} label={list[0]!.group}>
            {list.map((o) => (
              <option key={o.value} value={o.value}>
                {o.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

export interface RefProps extends FieldProps<string | null> {
  /** What choosing nothing is called, such as "None (income)". Without it, something has to be chosen. */
  none?: string | undefined;
}

/** A reference to one of some rows, or to none. One that points at something that is gone says so, and can be changed. */
function RefField(props: RefProps & { options: readonly Option[]; gone: string }) {
  const id = useId();
  const chosen = useChosen(props);
  const known = props.value === null || props.options.some((o) => o.value === props.value);
  return (
    <Shell id={id} label={props.label} hint={props.hint} error={chosen.error}>
      <select
        id={id}
        value={chosen.value ?? ""}
        disabled={props.disabled}
        aria-invalid={chosen.error !== undefined}
        aria-describedby={chosen.error !== undefined ? `${id}-error` : props.hint ? `${id}-hint` : undefined}
        onChange={(e) => void chosen.save(e.currentTarget.value === "" ? null : e.currentTarget.value)}
      >
        {(props.none !== undefined || props.value === null) && <option value="">{props.none ?? "Choose…"}</option>}
        {!known && <option value={props.value!}>{props.gone}</option>}
        <Options options={props.options} />
      </select>
    </Shell>
  );
}

const byName = (a: { name: string; id: string }, b: { name: string; id: string }): number => a.name.localeCompare(b.name, "sv") || (a.id < b.id ? -1 : 1);

export { UNCATEGORIZED };

/** The accounts of an economy as options, grouped by Account Type, with those without one last. */
export function accountOptions(accounts: readonly Row<"account">[], types: readonly Row<"accountType">[]): Option[] {
  const typeNames = new Map(types.map((t) => [t.id, t.name]));
  const group = (a: Row<"account">) => (a.accountType === null ? undefined : typeNames.get(a.accountType));
  const sorted = [...accounts].sort((a, b) => {
    const [ga, gb] = [group(a), group(b)];
    if (ga !== gb) return ga === undefined ? 1 : gb === undefined ? -1 : ga.localeCompare(gb, "sv");
    return byName(a, b);
  });
  return sorted.map((a) => ({ value: a.id, name: a.name, group: group(a) ?? UNCATEGORIZED }));
}

/**
 * One of the economy's accounts, listed by Account Type. `none` names the
 * choice of no account where there is one: a transfer without a from account
 * is income. `only` leaves accounts out, such as the account itself.
 */
export function AccountPicker(props: RefProps & { only?: (account: Row<"account">) => boolean }) {
  const book = useBook();
  const accounts = (book?.account ?? []).filter((a) => a.id === props.value || !props.only || props.only(a));
  return <RefField {...props} options={accountOptions(accounts, book?.accountType ?? [])} gone="An account that is deleted" />;
}

/** One of the budget's categories. */
export function CategoryPicker(props: RefProps) {
  const book = useBook();
  const options = [...(book?.category ?? [])].sort(byName).map((c) => ({ value: c.id, name: c.name }));
  return <RefField {...props} none={props.none ?? "None"} options={options} gone="A category that is deleted" />;
}

/** One of the Account Types. Without one, an account is Uncategorized. */
export function AccountTypePicker(props: RefProps) {
  const book = useBook();
  const options = [...(book?.accountType ?? [])].sort(byName).map((t) => ({ value: t.id, name: t.name }));
  return <RefField {...props} none={props.none ?? UNCATEGORIZED} options={options} gone="An account type that is deleted" />;
}

/** How pefigo names an Event where one is chosen: its name, its date, and whether it is unplanned. */
export function eventName(event: Row<"event">): string {
  return `${event.name} (${event.date === "" ? "no date" : shortDate(event.date)}${event.unplanned ? ", unplanned" : ""})`;
}

/**
 * The Event that an entry is in, or the Baseline. Choosing another one only
 * says so: use `moving` of ui/edit.ts to save it, which keeps the entry's days.
 */
export function EventPicker(props: RefProps) {
  const book = useBook();
  const options = [...(book?.event ?? [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : byName(a, b))).map((e) => ({ value: e.id, name: eventName(e) }));
  return <RefField {...props} none={props.none ?? "None (Baseline)"} options={options} gone="An Event that is deleted" />;
}

/** One of the currencies that pefigo has. `none` names leaving it open, which for a bill's amount is the economy's own. */
export function CurrencyPicker(props: FieldProps<string> & { none?: string | undefined }) {
  const options: Option[] = currencies.map((c) => ({ value: c.code, name: `${c.code} · ${c.name}` }));
  return <ChoiceField {...props} options={props.none === undefined ? options : [{ value: "", name: props.none }, ...options]} />;
}
