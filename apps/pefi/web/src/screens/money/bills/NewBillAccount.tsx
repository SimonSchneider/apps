// A new Bill account needs a name. Its Bills and the rest are on its page.
import type { Row } from "platform/sync/store.ts";
import { navigate } from "platform/ui/router.tsx";
import { maxLength } from "../../../schema.gen.ts";
import { useStore } from "../../../ui/context.tsx";
import { AccountPicker, NewSheet, TextField, useDraft } from "../../../ui/fields/index.ts";
import { DEFAULT_BILL_RECURRENCE, nameError } from "./checks.ts";

export function NewBillAccount({ economy, onClose }: { economy: Row<"economy">; onClose: () => void }) {
  const store = useStore();
  const draft = useDraft<{ name: string; from: string | null }>({ name: "", from: null });
  const create = () => {
    const id = store.create("billAccount", economy.id, {
      ...draft.values,
      // As pefigo's new Bill account: the 1st of every month, first in line, and switched on.
      recurrence: DEFAULT_BILL_RECURRENCE,
      priority: 0,
      createdAt: Date.now(),
    });
    // Its page takes the sheet's place, so that Back leads to the list.
    navigate(`/money/bills/${id}`, { replace: true });
  };
  return (
    <NewSheet title="New bill account" action="Add the bill account" ready={nameError(draft.values.name) === undefined} onCreate={create} onClose={onClose}>
      <p class="hint">A bill account pays its bills together, as one transfer on its days: what a household pays from one account.</p>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.billAccount.name} required placeholder="Such as Home, or Subscriptions" />
      <AccountPicker label="Pays from" {...draft.field("from")} none="External" only={(account) => !account.startup} />
    </NewSheet>
  );
}
