import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { useStore } from "../ui/context.tsx";
import { ContactSheet } from "../ui/forms.tsx";
import { aboveNote, callUrl, Note, useAbout } from "../ui/parts.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** Someone to call: what for, and how to reach them. */
export function Contact({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const [editing, setEditing] = useState(false);
  const contact = store.get("contact", id);
  const about = useAbout(property, contact?.about ?? null);
  if (!contact || contact.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.contacts;
  const call = callUrl(contact.phone);
  const canEdit = store.can("editor", property);
  return (
    <Screen
      title={contact.name}
      back={aboveNote(property, about)}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setEditing(true)}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      {call && (
        <a href={call} class="button primary wide">
          <Icon name="phone" /> {t.call(contact.name)}
        </a>
      )}
      <dl class="facts about">
        {contact.role && (
          <div>
            <dt>{t.role}</dt>
            <dd>{contact.role}</dd>
          </div>
        )}
        {contact.phone && (
          <div>
            <dt>{t.phone}</dt>
            <dd>{call ? <a href={call}>{contact.phone}</a> : contact.phone}</dd>
          </div>
        )}
        {contact.email && (
          <div>
            <dt>{t.email}</dt>
            <dd>
              <a href={`mailto:${contact.email}`}>{contact.email}</a>
            </dd>
          </div>
        )}
        {about && (
          <div>
            <dt>{t.about}</dt>
            <dd>
              <Link href={about.href}>{about.name}</Link>
            </dd>
          </div>
        )}
      </dl>
      <Note key={id} row={contact} />
      {editing && <ContactSheet scope={property} about={contact.about} contact={contact} onClose={() => setEditing(false)} />}
    </Screen>
  );
}
