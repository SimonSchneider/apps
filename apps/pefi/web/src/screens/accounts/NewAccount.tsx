// A new account needs a name and what kind it is. The rest is on its page.
import type { Row } from "platform/sync/store.ts";
import { navigate, useSearch } from "platform/ui/router.tsx";
import { useBook } from "../../model/useBook.ts";
import { maxLength } from "../../schema.ts";
import { useStore } from "../../ui/context.tsx";
import { AccountTypePicker, ChoiceField, EventPicker, NewSheet, TextField, UNCATEGORIZED, useDraft } from "../../ui/fields/index.ts";
import { STARTUP_DEFAULTS, eventError, nameError } from "./checks.ts";

type Holds = "money" | "shares";

/** What an account holds: pefigo's two modes of its form. The names are short enough for the list of a small phone, which cuts what doesn't fit. */
export const kinds = [
  { value: "money", name: "Money" },
  { value: "shares", name: "Startup shares" },
] as const;

/** What the chosen one means, under the list. */
export const kindHints: Record<Holds, string> = { money: "With balances that you record.", shares: "Valued by their investment rounds, without balances." };

export function NewAccount({ economy, onClose }: { economy: Row<"economy">; onClose: () => void }) {
  const store = useStore();
  const book = useBook();
  // Opened from an Event's page with ?event=<id>, the account is made in that Event, as pefigo's form with the Event chosen.
  const asked = new URLSearchParams(useSearch()).get("event");
  const draft = useDraft<{ name: string; accountType: string | null; holds: Holds; event: string | null }>({ name: "", accountType: null, holds: "money", event: asked });
  const known = (id: string) => book?.event.some((e) => e.id === id) ?? false;
  const create = () => {
    const { name, accountType, holds, event } = draft.values;
    const startup = holds === "shares";
    const id = store.create("account", economy.id, { name, accountType, startup, ...(startup ? STARTUP_DEFAULTS : {}), ...(event === null ? {} : { event }), createdAt: Date.now() });
    // Its page takes the sheet's place, so that Back leads to the list.
    navigate(`/balances/accounts/${id}`, { replace: true });
  };
  return (
    <NewSheet title="New account" action="Add the account" ready={nameError(draft.values.name) === undefined && eventError(draft.values.event, known) === undefined} onCreate={create} onClose={onClose}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.account.name} required />
      <AccountTypePicker label="Account type" {...draft.field("accountType")} none={UNCATEGORIZED} />
      <ChoiceField label="What it holds" {...draft.field("holds")} options={kinds} hint={kindHints[draft.values.holds]} />
      {asked !== null && <EventPicker label="Event" {...draft.field("event")} check={(id) => eventError(id, known)} hint="In an Event, the account is there only if the Event happens." />}
    </NewSheet>
  );
}
