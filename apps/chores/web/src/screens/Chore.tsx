import { useState } from "preact/hooks";
import { goBack, Link } from "platform/ui/router.tsx";
import { address, chores } from "../chores.ts";
import { near } from "../days.ts";
import { describe } from "../due.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { ChoreForm } from "../ui/form.tsx";
import { ChooseDay, useActions } from "../ui/rows.tsx";
import { useToday } from "../ui/today.ts";
import { count, Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** One chore: what to do with it, and how it repeats. */
export function Chore({ id }: { id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const now = useToday();
  const actions = useActions(store);
  const [choosing, setChoosing] = useState<"done" | "move">();
  const chore = chores(store).get(id);
  if (!chore) return <Missing chore />;
  const { row, dones, due } = chore;
  const canEdit = store.can("editor", row.scope);
  const back = `/lists/${row.scope}`;
  const link = address(row.link);
  return (
    <Screen title={row.name} back={back}>
      <p class="lead">
        {describe(row)}. {due ? `Due ${lower(near(due, now))}.` : "Finished."}
      </p>
      {link && (
        <a class="button wide" href={link} target="_blank" rel="noopener noreferrer">
          <Icon name="link" /> Open the link
        </a>
      )}
      {canEdit && (
        <div class="pair">
          <button type="button" class="primary" onClick={() => actions.done(chore)}>
            Done
          </button>
          <button type="button" onClick={() => setChoosing("done")}>
            Done earlier…
          </button>
          {due && (
            <button type="button" onClick={() => setChoosing("move")}>
              Move…
            </button>
          )}
        </div>
      )}

      <ul class="rows">
        <li>
          <Link href={`/chores/${id}/history`} class="row-link">
            <span>
              History
              <small>{dones[0] ? `Done ${count(dones.length, "time")}, last ${lower(near(dones[0].day, now))}` : "Not done yet"}</small>
            </span>
            <Icon name="next" />
          </Link>
        </li>
      </ul>

      <h2>Change it</h2>
      <ChoreForm
        key={id}
        chore={row}
        count={dones.length}
        now={now}
        disabled={!canEdit}
        action="Save"
        onSave={(values) => {
          const changed = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== row[name as keyof typeof values]));
          const scheduled = ["repeat", "interval", "on", "date"].some((name) => name in changed);
          store.batch(() => {
            // Where it was moved to, and which day it was done for, are about how it used to repeat.
            if (scheduled && row.movedTo) Object.assign(changed, { movedTo: "", movedFrom: "" });
            if (scheduled && dones[0]?.due) store.update(dones[0], { due: "" });
            if (Object.keys(changed).length > 0) store.update(row, changed);
          });
          toast({ text: "Saved" });
          goBack(back);
        }}
      />
      {canEdit && (
        <div class="danger-zone">
          <button
            type="button"
            class="danger wide"
            onClick={() => {
              store.remove(row);
              toast({ text: `${row.name} is deleted`, action: { label: "Undo", run: () => store.restore(row) } });
              goBack(back);
            }}
          >
            Delete the chore
          </button>
        </div>
      )}
      {choosing && (
        <ChooseDay
          what={choosing}
          chore={chore}
          now={now}
          onClose={() => setChoosing(undefined)}
          onChoose={(day) => {
            setChoosing(undefined);
            if (choosing === "done") actions.done(chore, day);
            else actions.move(chore, day);
          }}
        />
      )}
    </Screen>
  );
}

const lower = (text: string) => (/^(To|Yes)/.test(text) ? text.toLowerCase() : text);
