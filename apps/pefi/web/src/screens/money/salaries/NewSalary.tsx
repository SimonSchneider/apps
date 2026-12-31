// A new Salary needs a name, and whether its amounts are before tax. A gross
// one also needs where it is taxed. The rest is on its page.
import type { Row } from "platform/sync/store.ts";
import { navigate } from "platform/ui/router.tsx";
import { useBook } from "../../../model/useBook.ts";
import { maxLength } from "../../../schema.gen.ts";
import { useStore } from "../../../ui/context.tsx";
import { AccountPicker, ChoiceField, NewSheet, PlaceFields, TextField, eventName, useDraft } from "../../../ui/fields/index.ts";
import { DEFAULT_SALARY_RECURRENCE, grossError, nameError } from "./checks.ts";

type Kind = "net" | "gross";

/** pefigo's two kinds of Salary. */
export const salaryKinds = [
  { value: "net", name: "Net: what reaches the account" },
  { value: "gross", name: "Gross: before tax, in Sweden" },
] as const;

interface Values {
  name: string;
  kind: Kind;
  kommun: string;
  forsamling: string;
  to: string | null;
}

/** With `eventId`, the Salary starts in that Event: it is paid only if the Event happens. */
export function NewSalary({ economy, eventId, onClose }: { economy: Row<"economy">; eventId: string | null; onClose: () => void }) {
  const store = useStore();
  const book = useBook();
  const draft = useDraft<Values>({ name: "", kind: "net", kommun: "", forsamling: "", to: null });
  const event = book?.event.find((e) => e.id === eventId);
  const { name, kind, kommun, forsamling, to } = draft.values;
  const gross = kind === "gross";
  const create = () => {
    const id = store.create("salary", economy.id, {
      name,
      to,
      gross,
      ...(gross && { kommun, forsamling }),
      // As pefigo's new Salary: the 25th of every month, first in line, and switched on.
      recurrence: DEFAULT_SALARY_RECURRENCE,
      priority: 0,
      event: event?.id ?? null,
      createdAt: Date.now(),
    });
    // Its page takes the sheet's place, so that Back leads to the list.
    navigate(`/money/salaries/${id}`, { replace: true });
  };
  return (
    <NewSheet title="New salary" action="Add the salary" ready={nameError(name) === undefined && grossError(gross, kommun, forsamling) === undefined} onCreate={create} onClose={onClose}>
      {event && <p class="hint">In the Event {eventName(event)}: it is paid only if the Event happens.</p>}
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.salary.name} required placeholder="Such as the employer’s name" />
      <ChoiceField label="Its amounts are" {...draft.field("kind")} options={salaryKinds} hint={gross ? "Pefi works out the tax by Skatteverket’s table for where you are taxed." : undefined} />
      {gross && <PlaceFields kommun={kommun} forsamling={forsamling} maxLength={maxLength.salary.kommun} onSave={(fields) => draft.set(fields)} />}
      <AccountPicker label="Paid to" {...draft.field("to")} none="External" only={(account) => !account.startup} />
    </NewSheet>
  );
}
