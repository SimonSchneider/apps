import { useState } from "preact/hooks";
import { goBack } from "platform/ui/router.tsx";
import { address, chores } from "../chores.ts";
import { near, show } from "../days.ts";
import { describe } from "../due.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { ChoreForm } from "../ui/form.tsx";
import { ChooseDay, useActions } from "../ui/rows.tsx";
import { useToday } from "../ui/today.ts";
import { count, Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** How many times that it was done to show at first. */
const SOME = 10;

/** One chore: what to do with it, how it repeats, and when it was done. */
export function Chore({ id }: { id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const now = useToday();
  const actions = useActions(store);
  const [choosing, setChoosing] = useState<"done" | "move">();
  const [all, setAll] = useState(false);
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

      <h2>History</h2>
      {dones.length === 0 && <p class="hint">Not done yet</p>}
      <ul class="rows">
        {(all ? dones : dones.slice(0, SOME)).map((d) => (
          <li key={d.id}>
            <span>
              {show(d.day, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}
              {d.name && <small>{d.name}</small>}
            </span>
            {canEdit && (
              <button
                type="button"
                class="icon-button quiet"
                aria-label={`Remove ${show(d.day)}`}
                onClick={() => {
                  store.remove(d);
                  toast({ text: `${show(d.day)} is removed`, action: { label: "Undo", run: () => store.restore(d) } });
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!all && dones.length > SOME && (
        <button type="button" class="wide" onClick={() => setAll(true)}>
          Show all {count(dones.length, "time")}
        </button>
      )}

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
