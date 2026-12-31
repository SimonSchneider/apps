// A new Event needs a name and a date. What it adds is put in it afterwards.
import type { Row } from "platform/sync/store.ts";
import { navigate } from "platform/ui/router.tsx";
import { maxLength } from "../../../schema.gen.ts";
import { useStore } from "../../../ui/context.tsx";
import { DateField, NewSheet, Switch, TextField, useDraft } from "../../../ui/fields/index.ts";
import { dateError, nameError } from "./checks.ts";
import { pageOf } from "./entries.ts";

export function NewEvent({ economy, onClose }: { economy: Row<"economy">; onClose: () => void }) {
  const store = useStore();
  // Planned unless it is said otherwise, as in pefigo.
  const draft = useDraft({ name: "", date: "", planned: true });
  const { name, date, planned } = draft.values;
  const create = () => {
    const id = store.create("event", economy.id, { name, date, unplanned: !planned, createdAt: Date.now() });
    // Its page takes the sheet's place, so that Back leads to the Future.
    navigate(pageOf.event(id), { replace: true });
  };
  return (
    <NewSheet title="New Event" action="Add the Event" ready={nameError(name) === undefined && dateError(date) === undefined} onCreate={create} onClose={onClose}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.event.name} required placeholder="Buy an apartment" />
      <DateField label="Date" {...draft.field("date")} check={(typed) => (typed === "" ? undefined : dateError(typed))} hint="Everything in the Event is dated from this day. Moving it moves all of it." />
      <Switch label="Planned" {...draft.field("planned")} hint="A planned Event is in the Baseline. One that isn’t is left out of every number until it is planned." />
    </NewSheet>
  );
}
