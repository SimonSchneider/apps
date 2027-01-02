// What the screens of a place and of a thing have in common.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { above, Link } from "platform/ui/router.tsx";
import type { Store } from "platform/sync/store.ts";
import { mentions, occasionKey, occasionsOf, readGuide, type Contact, type Guide, type Linked } from "../guides.ts";
import { isManual } from "../manuals.ts";
import { byName, inOrder, kindOf, mayHold, parentOf, pathName, type Place, type Thing } from "../places.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { manualUrl } from "./manuals.tsx";
import { Icon } from "./widgets.tsx";

export const placeUrl = (place: Pick<Place, "id" | "scope">): string => `/p/${place.scope}/places/${place.id}`;
export const thingUrl = (thing: Pick<Thing, "id" | "scope">): string => `/p/${thing.scope}/things/${thing.id}`;
export const guideUrl = (guide: Pick<Guide, "id" | "scope">): string => `/p/${guide.scope}/guides/${guide.id}`;
export const contactUrl = (contact: Pick<Contact, "id" | "scope">): string => `/p/${contact.scope}/contacts/${contact.id}`;

export const taskUrl = (task: Pick<Row<"task">, "id" | "scope">): string => `/p/${task.scope}/tasks/${task.id}`;
export const entryUrl = (entry: Pick<Row<"record">, "id" | "scope">): string => `/p/${entry.scope}/log/${entry.id}`;

/** Above a place: the one that it's in, or else the map or the plan that it was opened from. */
export function abovePlace(store: Store, place: Place): string {
  const outer = parentOf(store.all("place", place.scope), place);
  return above(outer ? placeUrl(outer) : `/p/${place.scope}`, "/p/:property", "/p/:property/search", "/p/:property/map", "/p/:property/places/:id/plan");
}

/** Above a thing: the place that it's in, or else the list, the map or the plan that it was opened from. */
export function aboveThing(store: Store, thing: Thing): string {
  const place = store.get("place", thing.place ?? "");
  return above(place ? placeUrl(place) : `/p/${thing.scope}`, "/p/:property", "/p/:property/search", "/p/:property/map", "/p/:property/places/:id", "/p/:property/places/:id/plan");
}

/** Above a guide, a contact or a manual: what it's about, or else the list that it was opened from. */
export const aboveNote = (scope: string, about: { href: string } | undefined): string =>
  above(about?.href ?? `/p/${scope}`, "/p/:property", "/p/:property/search", "/p/:property/places/:id", "/p/:property/things/:id");

/** Where something that a guide's text links to is opened, if it's on the property. Of files, that's a manual. */
export function linkedUrl(store: Store, scope: string, kind: Linked | "file", id: string): string | undefined {
  if (kind === "file") {
    const file = store.get("file", id);
    return file?.scope === scope && isManual(file) ? manualUrl(file) : undefined;
  }
  const row = store.get(kind, id);
  return row?.scope === scope ? { place: placeUrl, thing: thingUrl, guide: guideUrl, contact: contactUrl }[kind](row) : undefined;
}

/** Places to open, each with what's in it. */
export function PlaceRows({ places }: { places: Place[] }) {
  const store = useStore();
  if (places.length === 0) return null;
  const all = store.all("place", places[0]!.scope);
  const things = store.all("thing", places[0]!.scope);
  return (
    <ul class="rows">
      {byName(places, words.locale).map((place) => {
        const inside = all.filter((p) => p.inside === place.id).length;
        const here = things.filter((t) => t.place === place.id).length;
        const kind = kindOf(place);
        return (
          <li key={place.id}>
            <Link href={placeUrl(place)} class="row-link">
              <span class="tile">
                <Icon name={kind || "place"} />
              </span>
              <span>
                {place.name}
                <small>{[inside > 0 && words.properties.places(inside), words.properties.things(here)].filter((part) => !!part).join(" · ")}</small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Things to open, each with what it is. where says which place each is in, for a list across places. */
export function ThingRows({ things, where }: { things: Thing[]; where?: boolean }) {
  const store = useStore();
  if (things.length === 0) return null;
  const places = where ? store.all("place", things[0]!.scope) : [];
  return (
    <ul class="rows">
      {byName(things, words.locale).map((thing) => {
        const place = places.find((p) => p.id === thing.place);
        const detail = [place && pathName(places, place), [thing.make, thing.model].filter((part) => part).join(" ")].filter((part) => !!part).join(" · ");
        return (
          <li key={thing.id}>
            <Link href={thingUrl(thing)} class="row-link">
              <span class="tile">
                <Icon name="thing" />
              </span>
              <span>
                {thing.name}
                {detail && <small>{detail}</small>}
              </span>
              <Icon name="next" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The lines that people keep about a thing or a place, and a way to add one. */
export function Facts({ about, scope }: { about: string; scope: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const t = words.facts;
  const facts = inOrder(store.all("fact", scope).filter((f) => f.about === about));
  const canEdit = store.can("editor", scope);
  if (facts.length === 0 && !canEdit) return null;
  const remove = (fact: Row<"fact">) => {
    store.remove(fact);
    toast({ text: words.gone(fact.label), action: { label: words.undo, run: () => store.restore(fact) } });
  };
  return (
    <section>
      <h2>{t.title}</h2>
      {facts.length === 0 && <p class="lead">{t.text}</p>}
      <dl class="facts">
        {facts.map((fact) => (
          <div key={fact.id}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
            {canEdit && (
              <button type="button" class="icon-button quiet" aria-label={t.deleteLabel(fact.label)} onClick={() => remove(fact)}>
                <Icon name="trash" />
              </button>
            )}
          </div>
        ))}
      </dl>
      {canEdit && (
        <form
          class="add fact"
          onSubmit={(e) => {
            e.preventDefault();
            if (!label.trim() || !value.trim()) return;
            store.create("fact", scope, { about, label: label.trim(), value: value.trim(), createdAt: Date.now() });
            setLabel("");
            setValue("");
          }}
        >
          <input aria-label={t.label} placeholder={t.labelHint} value={label} maxLength={maxLength.fact.label} autocomplete="off" enterKeyHint="next" onInput={(e) => setLabel(e.currentTarget.value)} />
          <input aria-label={t.value} placeholder={t.valueHint} value={value} maxLength={maxLength.fact.value} autocomplete="off" enterKeyHint="done" onInput={(e) => setValue(e.currentTarget.value)} />
          <button type="submit" disabled={!label.trim() || !value.trim()}>
            {words.add}
          </button>
        </form>
      )}
    </section>
  );
}

type Noted = Place | Thing | Contact | Row<"task"> | Row<"record">;

/** Free text about a thing, a place, a contact, a task or what was done. It saves when people leave it. */
export function Note({ row }: { row: Noted }) {
  const store = useStore();
  const [draft, setDraft] = useState<{ text: string; from: Noted }>();
  const canEdit = store.can("editor", row.scope);
  if (!row.note && !canEdit) return null;
  const save = () => {
    // From the row as it was when they began, so that what someone else wrote meanwhile is merged and not lost.
    if (draft && draft.text !== draft.from.note) store.update(draft.from as Row<"place">, { note: draft.text });
    setDraft(undefined);
  };
  return (
    <section>
      <h2 id="note">{words.note.title}</h2>
      <textarea
        aria-labelledby="note"
        rows={4}
        placeholder={words.note.hint}
        value={draft?.text ?? row.note}
        maxLength={maxLength.place.note}
        readOnly={!canEdit}
        onInput={(e) => setDraft({ text: e.currentTarget.value, from: draft?.from ?? row })}
        onBlur={save}
      />
    </section>
  );
}

/** Where something is: any place of the property, by its whole name, or none. */
export function PlaceChoice(props: { label: string; scope: string; value: string | null; moving?: Place; none?: string; onChange: (place: string | null) => void }) {
  const all = useStore().all("place", props.scope);
  const choices = (props.moving ? mayHold(all, props.moving) : all).map((place) => ({ id: place.id, name: pathName(all, place) }));
  return (
    <label class="field">
      <span>{props.label}</span>
      <select value={props.value ?? ""} onChange={(e) => props.onChange(e.currentTarget.value || null)}>
        <option value="">{props.none ?? words.place.nowhere}</option>
        {byName(choices, words.locale).map((place) => (
          <option key={place.id} value={place.id}>
            {place.name}
          </option>
        ))}
      </select>
    </label>
  );
}


/** The place or the thing that something is about, if it's there: what it's called, and where to open it. */
export function useAbout(scope: string, id: string | null): { name: string; href: string } | undefined {
  const store = useStore();
  const place = store.get("place", id ?? "");
  if (place?.scope === scope) return { name: pathName(store.all("place", scope), place), href: placeUrl(place) };
  const thing = store.get("thing", id ?? "");
  return thing?.scope === scope ? { name: thing.name, href: thingUrl(thing) } : undefined;
}

/** What something is about: the whole property, or one of its places or things. */
export function AboutChoice(props: { label: string; none: string; scope: string; value: string | null; onChange: (about: string | null) => void }) {
  const store = useStore();
  const places = store.all("place", props.scope);
  const things = store.all("thing", props.scope);
  const known = props.value === null || places.some((p) => p.id === props.value) || things.some((t) => t.id === props.value);
  return (
    <label class="field">
      <span>{props.label}</span>
      {/* What it was about may be gone, and then it's about nothing. */}
      <select value={known ? (props.value ?? "") : ""} onChange={(e) => props.onChange(e.currentTarget.value || null)}>
        <option value="">{props.none}</option>
        {places.length > 0 && (
          <optgroup label={words.property.places}>
            {byName(places.map((place) => ({ id: place.id, name: pathName(places, place) })), words.locale).map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </optgroup>
        )}
        {things.length > 0 && (
          <optgroup label={words.place.things}>
            {byName(things, words.locale).map((thing) => (
              <option key={thing.id} value={thing.id}>
                {thing.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

function GuideRow({ guide, where }: { guide: Guide; where: boolean }) {
  const store = useStore();
  const about = useAbout(guide.scope, guide.about);
  // Not every guide is something to tick off.
  const boxes = readGuide(store, guide).boxes.length;
  return (
    <li>
      <Link href={guideUrl(guide)} class="row-link">
        <span class="tile">
          <Icon name="guide" />
        </span>
        <span>
          {guide.name}
          <small>{[boxes > 0 && words.guides.steps(boxes), where && about?.name, guide.occasion.trim()].filter((part) => !!part).join(" · ")}</small>
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** Guides to open. where says what each is about, for a list across the property. */
export function GuideRows({ guides, where = false }: { guides: Guide[]; where?: boolean }) {
  if (guides.length === 0) return null;
  return (
    <ul class="rows">
      {byName(guides, words.locale).map((guide) => (
        <GuideRow key={guide.id} guide={guide} where={where} />
      ))}
    </ul>
  );
}

/** All guides of a property, and a way to see only those for one occasion. */
export function AllGuides({ scope }: { scope: string }) {
  const guides = useStore().all("guide", scope);
  const [chosen, setChosen] = useState("");
  const occasions = occasionsOf(guides, words.locale);
  // The occasion may go away while it's chosen, as when its last guide is deleted elsewhere.
  const only = occasions.find((occasion) => occasionKey(occasion) === chosen);
  return (
    <>
      {occasions.length > 0 && (
        <div class="chips">
          {["", ...occasions].map((occasion) => (
            <button key={occasion} type="button" aria-pressed={occasionKey(occasion) === (only ? chosen : "")} onClick={() => setChosen(occasionKey(occasion))}>
              {occasion || words.guides.all}
            </button>
          ))}
        </div>
      )}
      <GuideRows guides={only ? guides.filter((guide) => occasionKey(guide.occasion) === chosen) : guides} where />
    </>
  );
}

/** A number to call, as phones want it. Undefined if there's no digit in it. */
export const callUrl = (phone: string): string | undefined => (/\d/.test(phone) ? `tel:${phone.replace(/[^\d+]/g, "")}` : undefined);

/** People to open, each with a button that calls them. */
export function ContactRows({ contacts }: { contacts: Contact[] }) {
  if (contacts.length === 0) return null;
  return (
    <ul class="rows">
      {byName(contacts, words.locale).map((contact) => {
        const call = callUrl(contact.phone);
        return (
          <li key={contact.id}>
            <Link href={contactUrl(contact)} class="row-link">
              <span class="tile">
                <Icon name="person" />
              </span>
              <span>
                {contact.name}
                {(contact.role || contact.phone) && <small>{[contact.role, contact.phone].filter((part) => part).join(" · ")}</small>}
              </span>
            </Link>
            {call && (
              <a href={call} class="icon-button" aria-label={words.contacts.call(contact.name)}>
                <Icon name="phone" />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The guides and the contacts that are about a place or a thing, and the guides whose text links to it. */
export function Related({ about, scope, onNew }: { about: string; scope: string; onNew: (what: "guide" | "contact") => void }) {
  const store = useStore();
  const guides = store.all("guide", scope).filter((guide) => guide.about === about || mentions(guide, about));
  const contacts = store.all("contact", scope).filter((contact) => contact.about === about);
  return (
    <>
      {guides.length > 0 && <h2>{words.guides.title}</h2>}
      <GuideRows guides={guides} />
      {contacts.length > 0 && <h2>{words.contacts.title}</h2>}
      <ContactRows contacts={contacts} />
      {store.can("editor", scope) && (
        <div class="buttons more">
          <button type="button" onClick={() => onNew("guide")}>
            <Icon name="plus" /> {words.guides.new}
          </button>
          <button type="button" onClick={() => onNew("contact")}>
            <Icon name="plus" /> {words.contacts.new}
          </button>
        </div>
      )}
    </>
  );
}

/** What guests reported, the newest first, until someone has taken care of it. */
export function Reports({ scope }: { scope: string }) {
  const store = useStore();
  const { toast } = useApp();
  const reports = inOrder(store.all("report", scope)).reverse();
  if (reports.length === 0) return null;
  const t = words.guests.reports;
  return (
    <section>
      <h2>{t.title}</h2>
      <ul class="rows">
        {reports.map((report) => (
          <li key={report.id}>
            <span class="written">
              {report.text}
              <small>{[report.from, report.createdAt !== null && new Date(report.createdAt).toLocaleDateString(words.locale, { day: "numeric", month: "short", year: "numeric" })].filter((part) => !!part).join(" · ")}</small>
            </span>
            {store.can("editor", scope) && (
              <button
                type="button"
                aria-label={t.doneLabel(report.text)}
                onClick={() => {
                  store.remove(report);
                  toast({ text: t.gone, action: { label: words.undo, run: () => store.restore(report) } });
                }}
              >
                {t.done}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
