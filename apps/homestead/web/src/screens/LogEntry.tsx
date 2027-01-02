import { useState } from "preact/hooks";
import { above, goUp, Link } from "platform/ui/router.tsx";
import { cost } from "../say.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { contactUrl, guideUrl, Note, taskUrl, useAbout } from "../ui/parts.tsx";
import { Photos } from "../ui/photos.tsx";
import { EntrySheet } from "../ui/upkeep.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { currencyOf, removeEntry } from "../upkeep.ts";
import { day, words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** One line of the log: what was done, by whom and at what cost, with its photos. */
export function LogEntry({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const entry = store.get("record", id);
  const about = useAbout(property, entry?.about ?? null);
  const back = above(`/p/${property}/log`, "/p/:property", "/p/:property/search", "/p/:property/upkeep", "/p/:property/places/:id", "/p/:property/things/:id", "/p/:property/tasks/:id");
  if (!entry || entry.scope !== property) return <Missing thing back={back} />;
  const t = words.log;
  const canEdit = store.can("editor", property);
  const task = store.get("task", entry.task ?? "");
  const guide = store.get("guide", entry.guide ?? "");
  const contact = store.all("contact", property).find((c) => c.name === entry.by);
  return (
    <Screen
      title={entry.text}
      back={back}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setEditing(true)}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      <dl class="facts about">
        <div>
          <dt>{t.day}</dt>
          <dd>{day(entry.day)}</dd>
        </div>
        {about && (
          <div>
            <dt>{t.about}</dt>
            <dd>
              <Link href={about.href}>{about.name}</Link>
            </dd>
          </div>
        )}
        {entry.by && (
          <div>
            <dt>{t.by}</dt>
            <dd>{contact ? <Link href={contactUrl(contact)}>{entry.by}</Link> : entry.by}</dd>
          </div>
        )}
        {entry.cost !== null && (
          <div>
            <dt>{t.costs}</dt>
            <dd>{cost(entry.cost, currencyOf(store.get("property", property)))}</dd>
          </div>
        )}
        {guide && (
          <div>
            <dt>{t.guide}</dt>
            <dd>
              <Link href={guideUrl(guide)}>{guide.name}</Link>
            </dd>
          </div>
        )}
        {task && (
          <div>
            <dt>{t.task}</dt>
            <dd>
              <Link href={taskUrl(task)}>{task.name}</Link>
            </dd>
          </div>
        )}
      </dl>
      <Photos about={id} scope={property} text={t.photosText} />
      <Note key={id} row={entry} />
      {editing && (
        <EntrySheet
          scope={property}
          about={entry.about}
          entry={entry}
          onClose={() => setEditing(false)}
          onDelete={() => {
            toast({ text: words.gone(entry.text), action: { label: words.undo, run: removeEntry(store, entry) } });
            goUp(back);
          }}
        />
      )}
    </Screen>
  );
}
