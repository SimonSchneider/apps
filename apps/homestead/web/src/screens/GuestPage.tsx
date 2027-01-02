import { useEffect, useState } from "preact/hooks";
import { HttpError } from "platform/sync/syncer.ts";
import { api } from "../api.ts";
import type { GuestView } from "../guests.ts";
import { callUrl } from "../ui/parts.tsx";
import { Icon } from "../ui/widgets.tsx";
import { words } from "../words.ts";

/**
 * What someone sees who scanned the code in the house. They have no account
 * and no data on their phone, so this uses nothing of the rest of the app.
 */
export function GuestPage({ token }: { token: string }) {
  const [view, setView] = useState<GuestView | "gone" | "offline">();
  const t = words.guests.view;
  const load = () => {
    setView(undefined);
    api.guest(token).then(setView, (err) => setView(err instanceof HttpError && err.status === 404 ? "gone" : "offline"));
  };
  useEffect(load, [token]);
  const title = view === "gone" ? t.gone.title : typeof view === "object" ? t.title(view.property) : "Homestead";
  useEffect(() => {
    document.title = title;
  }, [title]);
  if (typeof view !== "object") {
    return (
      <main class="welcome">
        {view === "gone" && <h1>{title}</h1>}
        <p>{view === "gone" ? t.gone.text : view === "offline" ? t.offline : t.getting}</p>
        {view === "offline" && (
          <button type="button" onClick={load}>
            {t.again}
          </button>
        )}
      </main>
    );
  }
  const { facts, contacts } = view;
  return (
    <main class="guest">
      <h1>{title}</h1>
      <p class="lead">{facts.length + contacts.length > 0 ? t.text : t.empty}</p>
      {facts.length > 0 && (
        <>
          <h2>{words.guests.facts.title}</h2>
          <dl class="facts">
            {facts.map((fact, i) => (
              <div key={i}>
                <dt>
                  {fact.label}
                  <small>{fact.about}</small>
                </dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {contacts.length > 0 && (
        <>
          <h2>{words.guests.contacts.title}</h2>
          <ul class="rows">
            {contacts.map((contact, i) => {
              const call = callUrl(contact.phone);
              return (
                <li key={i}>
                  <span>
                    {contact.name}
                    <small>{[contact.role, contact.phone].filter((part) => part).join(" · ")}</small>
                  </span>
                  {call && (
                    <a href={call} class="button primary" aria-label={words.contacts.call(contact.name)}>
                      <Icon name="phone" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
