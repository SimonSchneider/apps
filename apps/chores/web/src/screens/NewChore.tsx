import { useState } from "preact/hooks";
import { goBack } from "platform/ui/router.tsx";
import { useApp, useStore } from "../ui/context.tsx";
import { ChoreForm } from "../ui/form.tsx";
import { useToday } from "../ui/today.ts";
import { Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

export function NewChore(props: { list?: string }) {
  const store = useStore();
  const { toast } = useApp();
  const now = useToday();
  const lists = store
    .all("list")
    .filter((l) => store.can("editor", l.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const [chosen, setChosen] = useState(props.list ?? lists[0]?.id);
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
          toast({ text: `${values.name} is added` });
          goBack(back);
        }}
      />
    </Screen>
  );
}
