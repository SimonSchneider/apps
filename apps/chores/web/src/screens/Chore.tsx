import { useState } from "preact/hooks";
import { app } from "platform/app.ts";
import { above, goUp, Link } from "platform/ui/router.tsx";
import { address, change, chores, dueBefore } from "../chores.ts";
import { describe, near } from "../say.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { ChoreForm } from "../ui/form.tsx";
import { ChooseDay, lateBy, useActions } from "../ui/rows.tsx";
import { useToday } from "platform/ui/today.ts";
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
  const back = above(`/lists/${row.scope}`, "/", "/history", "/lists/:id/history");
  const link = address(row.link);
  // How things stand, in the words of its row in a list.
  const today = dones[0]?.day === now ? dones[0] : undefined;
  const was = dueBefore(chore);
  const overdue = due && lateBy(due, now);
  return (
    <Screen title={row.name} back={back} saves={canEdit} whole>
      <p class="lead">
        {describe(row)}. {today && `Done today${today.name ? ` by ${today.name}` : ""}. `}
        {!due ? "Finished" : was ? `Moved to ${lower(near(due, now))}, was due ${lower(near(was, now))}` : `Due ${lower(near(due, now))}`}
        {overdue && ", "}
        {overdue && <strong class="late">{overdue}</strong>}.
      </p>
      {!canEdit && <p class="lead">{app.texts.people!.viewOnly("list")}</p>}
      {link && (
        <a class="button wide" href={link} target="_blank" rel="noopener noreferrer">
          <Icon name="link" /> Open the link
        </a>
      )}
      {canEdit && (
        <div class="pair">
          {today ? (
            // Doing it again would only change who did it.
            <button
              type="button"
              onClick={() => {
                store.remove(today);
                actions.undone(id);
              }}
            >
              Undo
            </button>
          ) : (
            <button type="button" class="primary" onClick={() => actions.done(chore)}>
              Done
            </button>
          )}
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

      {canEdit && (
        <>
          <h2>Change it</h2>
          <ChoreForm
            key={id}
            chore={row}
            count={dones.length}
            now={now}
            action="Save"
            onSave={(values) => {
              change(store, chore, values);
              toast({ text: "Saved" });
              goUp(back);
            }}
          />
        </>
      )}
      {canEdit && (
        <div class="danger-zone">
          <button
            type="button"
            class="danger wide"
            onClick={() => {
              store.remove(row);
              toast({ text: `${row.name} is deleted`, action: { label: "Undo", run: () => store.restore(row) } });
              goUp(back);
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
