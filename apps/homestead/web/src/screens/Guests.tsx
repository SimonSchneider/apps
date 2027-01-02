import { useEffect, useMemo, useState } from "preact/hooks";
import { loginUrl } from "platform/api.ts";
import { api, errorMessage } from "../api.ts";
import { readGuide, type Reads } from "../guides.ts";
import { callable, factsAbout } from "../guests.ts";
import { byName } from "../places.ts";
import { drawing, qrCode } from "../qr.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Confirm, CopyLink, Screen, Sheet } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** The code that lets guests in, and what they then see. */
export function Guests({ id }: { id: string }) {
  const store = useStore();
  const property = store.get("property", id);
  if (!property) return <Missing thing />;
  const t = words.guests;
  const canEdit = store.can("editor", id);
  const rows: Reads = { all: (type) => store.all(type, id), get: (type, id) => store.get(type, id) };
  return (
    <Screen title={t.title} back={`/p/${id}/sharing`}>
      <p class="lead">{t.text}</p>
      <h2>{t.code.title}</h2>
      <GuestCode property={id} name={property.name} />
      <Chosen
        texts={t.guides}
        canEdit={canEdit}
        choices={byName(store.all("guide", id), words.locale).map((guide) => ({
          id: guide.id,
          name: guide.name,
          detail: [words.guides.steps(readGuide(store, guide).boxes.length), guide.occasion.trim()].filter((part) => part).join(" · "),
          chosen: guide.guests,
          choose: (guests) => store.update(guide, { guests }),
        }))}
      />
      <Chosen
        texts={t.facts}
        canEdit={canEdit}
        choices={factsAbout(rows).map(({ fact, about }) => ({
          id: fact.id,
          name: `${fact.label}: ${fact.value}`,
          detail: about,
          chosen: fact.guests,
          choose: (guests) => store.update(fact, { guests }),
        }))}
      />
      <Chosen
        texts={t.contacts}
        canEdit={canEdit}
        choices={callable(rows).map((contact) => ({
          id: contact.id,
          name: contact.name,
          detail: [contact.role, contact.phone].filter((part) => part).join(" · "),
          chosen: contact.guests,
          choose: (guests) => store.update(contact, { guests }),
        }))}
      />
    </Screen>
  );
}

/** Creating, printing and turning off the code, for owners. */
function GuestCode({ property, name }: { property: string; name: string }) {
  const { status, toast } = useApp();
  const store = useStore();
  /** Null if there's none, and undefined until it's known. */
  const [token, setToken] = useState<string | null>();
  const [error, setError] = useState<string>();
  const [turningOff, setTurningOff] = useState(false);
  const t = words.guests.code;
  const isOwner = store.can("owner", property);
  const load = () =>
    api.guestLink(property).then(
      (link) => {
        setToken(link.token);
        setError(undefined);
      },
      (err) => setError(errorMessage(err)),
    );
  // Before the first sync, the server doesn't know the property.
  const known = (store.scope(property)?.cursor ?? 0) > 0;
  useEffect(() => {
    if (isOwner && known) void load();
    else if (isOwner && (status === "offline" || status === "signedOut")) setError(errorMessage(undefined));
  }, [property, isOwner, known, status]);
  const attempt = (work: Promise<unknown>) => work.catch((err) => toast({ text: errorMessage(err) }));

  if (status === "local") {
    return (
      <>
        <p class="lead">{t.local}</p>
        <a class="button primary wide" href={loginUrl()}>
          {words.signIn}
        </a>
      </>
    );
  }
  if (!isOwner) return <p class="lead">{t.notOwner}</p>;
  if (!token) {
    return (
      <>
        <p class="lead">{t.none}</p>
        {error && <p class="hint">{error}</p>}
        <button type="button" class="primary wide" disabled={token === undefined} onClick={() => void attempt(api.createGuestLink(property).then((link) => setToken(link.token)))}>
          {t.create}
        </button>
      </>
    );
  }
  const link = `${location.origin}/guest/${token}`;
  return (
    <>
      <QrCode text={link} label={t.title} />
      <CopyLink label={t.label} text={t.text} value={link} />
      <div class="buttons more">
        <button type="button" class="primary" onClick={() => print()}>
          {t.print}
        </button>
        {/* On a page of its own, as it would be for them. */}
        <a class="button" href={link} target="_blank" rel="noopener">
          {t.look}
        </a>
        <button type="button" class="danger" onClick={() => setTurningOff(true)}>
          {t.turnOff}
        </button>
      </div>
      <div class="poster">
        <h1>{words.guests.poster.title(name)}</h1>
        <p>{words.guests.poster.text}</p>
        <QrCode text={link} />
      </div>
      {turningOff && (
        <Confirm
          {...t.turningOff}
          onClose={() => setTurningOff(false)}
          onConfirm={() => {
            setTurningOff(false);
            void attempt(
              api.removeGuestLink(property).then(() => {
                setToken(null);
                toast({ text: t.off });
              }),
            );
          }}
        />
      )}
    </>
  );
}

/** Dark on white also in the dark, with the white border that cameras need. */
function QrCode({ text, label }: { text: string; label?: string }) {
  const code = useMemo(() => qrCode(text), [text]);
  const size = code.length + 8;
  return (
    <svg class="qr" viewBox={`-4 -4 ${size} ${size}`} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" })}>
      <rect x="-4" y="-4" width={size} height={size} fill="#fff" />
      <path d={drawing(code)} fill="#000" />
    </svg>
  );
}

interface Choice {
  id: string;
  name: string;
  detail: string;
  chosen: boolean;
  choose: (chosen: boolean) => void;
}

/** What guests see of one kind, and a sheet to choose it from everything that there is. */
function Chosen({ texts, choices, canEdit }: { texts: { title: string; none: string; nothing: string; choose: string }; choices: Choice[]; canEdit: boolean }) {
  const [choosing, setChoosing] = useState(false);
  const chosen = choices.filter((choice) => choice.chosen);
  return (
    <section>
      <h2>{texts.title}</h2>
      {chosen.length === 0 && <p class="lead">{choices.length === 0 ? texts.nothing : texts.none}</p>}
      <ul class="rows">
        {chosen.map((choice) => (
          <li key={choice.id}>
            <span>
              {choice.name}
              <small>{choice.detail}</small>
            </span>
          </li>
        ))}
      </ul>
      {canEdit && choices.length > 0 && (
        <button type="button" class="wide" onClick={() => setChoosing(true)}>
          {texts.choose}
        </button>
      )}
      {choosing && (
        <Sheet title={texts.title} onClose={() => setChoosing(false)}>
          <ul class="rows">
            {choices.map((choice) => (
              <li key={choice.id}>
                <label class="check">
                  <input type="checkbox" checked={choice.chosen} onChange={(e) => choice.choose(e.currentTarget.checked)} />
                  <span>
                    {choice.name}
                    <small>{choice.detail}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" class="primary wide" onClick={() => setChoosing(false)}>
            {words.guests.done}
          </button>
        </Sheet>
      )}
    </section>
  );
}
