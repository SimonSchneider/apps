import { useState } from "preact/hooks";
import type { Row, Store } from "platform/sync/store.ts";
import { goBack } from "platform/ui/router.tsx";
import { useApp, useStore } from "../ui/context.tsx";
import { ChoreForm } from "../ui/form.tsx";
import { useToday } from "platform/ui/today.ts";
import { Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** Where the list is kept that a chore was last added to, on this device. */
const LAST = "chores.addedTo";

/** The list that a new chore most likely belongs to: where the last one went, or else the one with the most chores. */
function usual(store: Store, lists: Row<"list">[]): string | undefined {
  const last = localStorage.getItem(LAST);
  if (lists.some((l) => l.id === last)) return last!;
  const chores = store.all("chore");
  const size = (list: Row<"list">) => chores.filter((c) => c.scope === list.id).length;
  // The first of the largest, as they're in the order of the menu.
  return lists.reduce<Row<"list"> | undefined>((most, l) => (most && size(most) >= size(l) ? most : l), undefined)?.id;
}

export function NewChore(props: { list?: string }) {
  const store = useStore();
  const { toast } = useApp();
  const now = useToday();
  const lists = store
    .all("list")
    .filter((l) => store.can("editor", l.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const [chosen, setChosen] = useState(() => props.list ?? usual(store, lists));
  const list = lists.find((l) => l.id === chosen);
  if (!list) return <Missing list />;
  const back = props.list ? `/lists/${props.list}` : "/";
  return (
    <Screen title="New chore" back={back} saves>
      {!props.list && lists.length > 1 && (
        <label class="field">
          <span>List</span>
          <select value={list.id} onChange={(e) => setChosen(e.currentTarget.value)}>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ChoreForm
        count={0}
        now={now}
        action="Add chore"
        onSave={(values) => {
          store.create("chore", list.id, { ...values, createdOn: now });
          localStorage.setItem(LAST, list.id);
          toast({ text: `${values.name} is added` });
          goBack(back);
        }}
      />
    </Screen>
  );
}
