import { useEffect, useState } from "preact/hooks";
import { HttpError } from "platform/sync/syncer.ts";
import { Link, match, usePath } from "platform/ui/router.tsx";
import { api } from "../api.ts";
import { blocksOf, boxesOf } from "../guides.ts";
import type { GuestView } from "../guests.ts";
import { byName } from "../places.ts";
import { maxLength } from "../schema.ts";
import { callUrl } from "../ui/parts.tsx";
import { Icon, Sheet } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { GuestGuide, guestGuideUrl } from "./GuestGuide.tsx";

/**
 * What someone sees who scanned the code in the house. They have no account
 * and no data on their phone, so this uses nothing of the rest of the app.
 */
export function GuestPage({ token }: { token: string }) {
  const [view, setView] = useState<GuestView | "gone" | "offline">();
  const path = usePath();
  const t = words.guests.view;
  const load = () => {
    setView(undefined);
    api.guest(token).then(setView, (err) => setView(err instanceof HttpError && err.status === 404 ? "gone" : "offline"));
  };
  useEffect(load, [token]);
  const title = view === "gone" ? t.gone.title : typeof view === "object" ? t.title(view.property) : "Homestead";
  useEffect(() => {
    document.title = title;
  }, [title, path]);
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
  const reading = match("/guest/:token/guides/:id", path);
  const guide = reading && view.guides.find((guide) => guide.id === reading["id"]);
  if (guide) return <GuestGuide key={guide.id} token={token} guide={guide} view={view} />;
  const { guides, facts, contacts } = view;
  return (
    <main class="guest">
      <h1>{title}</h1>
      <p class="lead">{guides.length + facts.length + contacts.length > 0 ? t.text : t.empty}</p>
      {guides.length > 0 && (
        <>
          <h2>{words.guests.guides.title}</h2>
          <ul class="rows">
            {byName(guides, words.locale).map((guide) => {
              const boxes = boxesOf(blocksOf(guide.text)).length;
              return (
                <li key={guide.id}>
                  <Link href={guestGuideUrl(token, guide.id)} class="row-link">
                    <span class="tile">
                      <Icon name="guide" />
                    </span>
                    <span>
                      {guide.name}
                      {boxes > 0 && <small>{words.guides.steps(boxes)}</small>}
                    </span>
                    <Icon name="next" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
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
      <Report token={token} />
    </main>
  );
}

/** Telling the hosts that something is wrong, which is all that guests can write. */
function Report({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [state, setState] = useState<"sending" | "sent" | "failed" | "tooMany">();
  const t = words.guests.view.report;
  const send = async () => {
    if (!text.trim() || state === "sending") return;
    setState("sending");
    try {
      await api.report(token, { text: text.trim(), from: from.trim() });
      setState("sent");
      setText("");
      setOpen(false);
    } catch (err) {
      // What they wrote stays, to send it again.
      setState(err instanceof HttpError && err.status === 429 ? "tooMany" : "failed");
    }
  };
  return (
    <>
      <p role="status" class="lead">
        {state === "sent" && t.sent}
      </p>
      <button
        type="button"
        class="wide"
        onClick={() => {
          setState(undefined);
          setOpen(true);
        }}
      >
        {t.open}
      </button>
      {open && (
        <Sheet title={t.open} onClose={() => setOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label class="field">
              <span>{t.text}</span>
              <textarea rows={4} placeholder={t.hint} value={text} maxLength={maxLength.report.text} required onInput={(e) => setText(e.currentTarget.value)} />
            </label>
            <label class="field">
              <span>{t.from}</span>
              <input value={from} maxLength={maxLength.report.from} autocomplete="name" onInput={(e) => setFrom(e.currentTarget.value)} />
            </label>
            <p class="hint">{t.note}</p>
            {(state === "failed" || state === "tooMany") && (
              <p class="error" role="alert">
                {t[state]}
              </p>
            )}
            <div class="buttons">
              <button type="submit" class="primary" disabled={!text.trim() || state === "sending"}>
                {t.send}
              </button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}
