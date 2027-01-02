import { useState } from "preact/hooks";
import { above, goUp, Link } from "platform/ui/router.tsx";
import { useToday } from "platform/ui/today.ts";
import { near, repeats } from "../say.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Note, useAbout } from "../ui/parts.tsx";
import { ChooseDay, EntryRows, TaskSheet, useActions, When } from "../ui/upkeep.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { movedFrom, removeEntry, upkeepOf } from "../upkeep.ts";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** One task: when it's due, what to do with it, and when it was done. */
export function Task({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const now = useToday();
  const actions = useActions();
  const [sheet, setSheet] = useState<"edit" | "done" | "move">();
  const upkeep = upkeepOf(store, property).find((u) => u.task.id === id);
  const about = useAbout(property, upkeep?.task.about ?? null);
  if (!upkeep) return <Missing thing back={`/p/${property}/upkeep`} />;
  const t = words.upkeep;
  const { task, done, due } = upkeep;
  const canEdit = store.can("editor", property);
  const back = above(`/p/${property}/upkeep`, "/p/:property", "/p/:property/search", "/p/:property/places/:id", "/p/:property/things/:id");
  const today = done.find((entry) => entry.day === now);
  const was = movedFrom(upkeep);
  return (
    <Screen
      title={task.name}
      back={back}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setSheet("edit")}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      {about && (
        <p class="way task-about">
          <Link href={about.href}>{about.name}</Link>
        </p>
      )}
      <p class="lead">
        {repeats(task)}
        {" · "}
        {due === undefined ? t.finished : due < now ? <When due={due} now={now} /> : t.dueOn(near(due, now))}
        {was && ` · ${t.wasDue(near(was, now))}`}
      </p>
      {canEdit && (
        <div class="buttons fitted">
          {today ? (
            <button type="button" onClick={() => toast({ text: t.notDone(task.name), action: { label: words.undo, run: removeEntry(store, today) } })}>
              {words.undo}
            </button>
          ) : (
            due !== undefined && (
              <button type="button" class="primary" onClick={() => actions.done(upkeep)}>
                <Icon name="check" /> {t.done}
              </button>
            )
          )}
          <button type="button" onClick={() => setSheet("done")}>
            {t.doneEarlier}
          </button>
          {due !== undefined && (
            <button type="button" onClick={() => setSheet("move")}>
              {t.move}
            </button>
          )}
        </div>
      )}
      {done.length > 0 && <h2>{t.history}</h2>}
      <EntryRows entries={done} year />
      <Note key={id} row={task} />
      {sheet === "edit" && (
        <TaskSheet
          scope={property}
          about={task.about}
          upkeep={upkeep}
          onClose={() => setSheet(undefined)}
          onDelete={() => {
            store.remove(task);
            toast({ text: words.gone(task.name), action: { label: words.undo, run: () => store.restore(task) } });
            goUp(back);
          }}
        />
      )}
      {(sheet === "done" || sheet === "move") && (
        <ChooseDay what={sheet} name={task.name} onClose={() => setSheet(undefined)} onChoose={(day) => (sheet === "done" ? actions.done(upkeep, day) : actions.move(upkeep, day))} />
      )}
    </Screen>
  );
}
