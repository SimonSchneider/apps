// The sheets in which places, things, guides and contacts are made and changed.
import { useState } from "preact/hooks";
import { goBack, navigate } from "platform/ui/router.tsx";
import { moveStep, stepsOf, type Contact, type Guide, type Step } from "../guides.ts";
import { KINDS, kindOf, parentOf, withAllInside, type Kind, type Place, type Thing } from "../places.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { AboutChoice, guideUrl, PlaceChoice, placeUrl, useAbout } from "./parts.tsx";
import { photosOf } from "./photos.tsx";
import { Icon, Sheet } from "./widgets.tsx";

function Text(props: { label: string; value: string; max: number; kind?: "date" | "tel" | "email"; hint?: string; onInput: (value: string) => void }) {
  const input = { value: props.value, autocomplete: "off", onInput: (e: { currentTarget: HTMLInputElement }) => props.onInput(e.currentTarget.value) };
  const text = { ...input, maxLength: props.max, ...(props.hint !== undefined && { placeholder: props.hint }) };
  return (
    <label class="field">
      <span>{props.label}</span>
      {/* One by one, as the types of an input depend on its kind. */}
      {props.kind === "date" ? <input type="date" {...input} /> : props.kind === "tel" ? <input type="tel" {...text} /> : props.kind === "email" ? <input type="email" {...text} /> : <input {...text} />}
    </label>
  );
}

/** Only what they changed, so that what someone else changed meanwhile stays. */
function changedIn<T extends object>(written: T, row: { [K in keyof T]: unknown }): Partial<T> {
  return Object.fromEntries(Object.entries(written).filter(([field, value]) => value !== row[field as keyof T])) as Partial<T>;
}

/** A new place in another one, or in none. Or an existing one, to change, move or delete. */
export function PlaceSheet(props: { scope: string; inside: string | null; place?: Place; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { place, scope } = props;
  const t = words.place;
  const [name, setName] = useState(place?.name ?? "");
  const [kind, setKind] = useState<Kind>(place ? kindOf(place) : props.inside ? "room" : "building");
  const [inside, setInside] = useState(place ? place.inside : props.inside);

  const save = () => {
    if (!name.trim()) return;
    if (place) store.update(place, { name: name.trim(), kind, ...(inside !== place.inside && { inside }) });
    else store.create("place", scope, { name: name.trim(), kind, inside, createdAt: Date.now() });
    props.onClose();
  };
  const remove = (place: Place) => {
    const all = store.all("place", scope);
    const above = parentOf(all, place);
    const places = withAllInside(all, place);
    const ids = new Set(places.map((p) => p.id));
    const things = store.all("thing", scope).filter((thing) => ids.has(thing.place ?? ""));
    const about = new Set([...ids, ...things.map((thing) => thing.id)]);
    const facts = [...store.all("fact", scope).filter((fact) => about.has(fact.about ?? "")), ...photosOf(store.all("file", scope), about), ...store.all("opening", scope).filter((opening) => ids.has(opening.place ?? ""))];
    store.batch(() => [...facts, ...things, ...places].forEach((row) => store.remove(row)));
    toast({
      text: t.deleted(place.name, places.length - 1, things.length),
      action: { label: words.undo, run: () => store.batch(() => [...places, ...things, ...facts].forEach((row) => store.restore(row))) },
    });
    goBack(above ? placeUrl(above) : `/p/${scope}`);
  };
  return (
    <Sheet title={place ? t.editing : props.inside ? t.newHere : words.property.newPlace} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={words.name} value={name} max={maxLength.place.name} onInput={setName} />
        <label class="field">
          <span>{t.kind}</span>
          <select value={kind} onChange={(e) => setKind(e.currentTarget.value as Kind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        {place && <PlaceChoice label={t.inside} scope={scope} value={inside} moving={place} onChange={setInside} />}
        <button type="submit" class="primary wide" disabled={!name.trim()}>
          {place ? words.save : t.create}
        </button>
        {place && (
          <button type="button" class="danger wide below" onClick={() => remove(place)}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** A new thing in a place, or an existing one, to change, move or delete. */
export function ThingSheet(props: { scope: string; place: string | null; thing?: Thing; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { thing, scope } = props;
  const t = words.thing;
  const [fields, setFields] = useState({
    name: thing?.name ?? "",
    make: thing?.make ?? "",
    model: thing?.model ?? "",
    serial: thing?.serial ?? "",
    bought: thing?.bought ?? "",
    warrantyUntil: thing?.warrantyUntil ?? "",
    place: thing ? thing.place : props.place,
  });
  const set = (changed: Partial<typeof fields>) => setFields({ ...fields, ...changed });
  const name = fields.name.trim();

  const save = () => {
    if (!name) return;
    const written = { ...fields, name, make: fields.make.trim(), model: fields.model.trim(), serial: fields.serial.trim() };
    if (thing) {
      const changed = changedIn(written, thing);
      if (Object.keys(changed).length > 0) store.update(thing, changed);
    } else store.create("thing", scope, { ...written, createdAt: Date.now() });
    props.onClose();
  };
  const remove = (thing: Thing) => {
    const place = store.get("place", thing.place ?? "");
    const facts = [...store.all("fact", scope).filter((fact) => fact.about === thing.id), ...photosOf(store.all("file", scope), new Set([thing.id]))];
    store.batch(() => [...facts, thing].forEach((row) => store.remove(row)));
    toast({ text: words.gone(thing.name), action: { label: words.undo, run: () => store.batch(() => [thing, ...facts].forEach((row) => store.restore(row))) } });
    goBack(place ? placeUrl(place) : `/p/${scope}`);
  };
  return (
    <Sheet title={thing ? t.editing : words.place.newThing} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={words.name} value={fields.name} max={maxLength.thing.name} onInput={(name) => set({ name })} />
        <Text label={t.make} value={fields.make} max={maxLength.thing.make} onInput={(make) => set({ make })} />
        <Text label={t.model} value={fields.model} max={maxLength.thing.model} onInput={(model) => set({ model })} />
        {thing && (
          <>
            <Text label={t.serial} value={fields.serial} max={maxLength.thing.serial} onInput={(serial) => set({ serial })} />
            <Text label={t.bought} kind="date" value={fields.bought} max={10} onInput={(bought) => set({ bought })} />
            <Text label={t.warrantyUntil} kind="date" value={fields.warrantyUntil} max={10} onInput={(warrantyUntil) => set({ warrantyUntil })} />
            <PlaceChoice label={t.place} scope={scope} value={fields.place} onChange={(place) => set({ place })} />
          </>
        )}
        <button type="submit" class="primary wide" disabled={!name}>
          {thing ? words.save : t.create}
        </button>
        {thing && (
          <button type="button" class="danger wide below" onClick={() => remove(thing)}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** A new guide about a place, a thing or the whole property. Or an existing one, to change or delete. */
export function GuideSheet(props: { scope: string; about: string | null; guide?: Guide; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { guide, scope } = props;
  const t = words.guides;
  const was = useAbout(scope, guide?.about ?? null);
  const [fields, setFields] = useState({ name: guide?.name ?? "", occasion: guide?.occasion ?? "", about: guide ? guide.about : props.about });
  const set = (changed: Partial<typeof fields>) => setFields({ ...fields, ...changed });
  const name = fields.name.trim();

  const save = () => {
    if (!name) return;
    const written = { ...fields, name, occasion: fields.occasion.trim() };
    if (guide) {
      const changed = changedIn(written, guide);
      if (Object.keys(changed).length > 0) store.update(guide, changed);
      props.onClose();
    } else navigate(guideUrl({ scope, id: store.create("guide", scope, { ...written, createdAt: Date.now() }) })); // to write its steps
  };
  const remove = (guide: Guide) => {
    const steps = stepsOf(store.all("step", scope), guide.id);
    store.batch(() => [...steps, guide].forEach((row) => store.remove(row)));
    toast({ text: words.gone(guide.name), action: { label: words.undo, run: () => store.batch(() => [guide, ...steps].forEach((row) => store.restore(row))) } });
    goBack(was?.href ?? `/p/${scope}`);
  };
  return (
    <Sheet title={guide ? t.editing : t.new} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={words.name} value={fields.name} max={maxLength.guide.name} onInput={(name) => set({ name })} />
        <Text label={t.occasion} value={fields.occasion} max={maxLength.guide.occasion} hint={t.occasionHint} onInput={(occasion) => set({ occasion })} />
        <AboutChoice label={t.about} none={t.wholeProperty} scope={scope} value={fields.about} onChange={(about) => set({ about })} />
        <button type="submit" class="primary wide" disabled={!name}>
          {guide ? words.save : t.create}
        </button>
        {guide && (
          <button type="button" class="danger wide below" onClick={() => remove(guide)}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** One step of a guide: what it says, what it leads to, and where it comes. */
export function StepSheet(props: { guide: Guide; step: Step; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { guide } = props;
  const t = words.guides;
  // The step as it is now, as moving it changes it while this is open.
  const step = store.get("step", props.step.id);
  const [text, setText] = useState(props.step.text);
  const [about, setAbout] = useState(props.step.about);
  if (!step) return null;
  const steps = stepsOf(store.all("step", guide.scope), guide.id);
  const at = steps.findIndex((s) => s.id === step.id);

  const save = () => {
    if (!text.trim()) return;
    // The text from the step as it was when they began, so that what someone else wrote meanwhile is merged.
    if (text.trim() !== props.step.text) store.update(props.step, { text: text.trim() });
    if (about !== step.about) store.update(step, { about });
    props.onClose();
  };
  const remove = () => {
    store.remove(step);
    toast({ text: t.stepGone, action: { label: words.undo, run: () => store.restore(step) } });
    props.onClose();
  };
  return (
    <Sheet title={t.editingStep} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label class="field">
          <span>{t.stepText}</span>
          <textarea rows={3} value={text} maxLength={maxLength.step.text} onInput={(e) => setText(e.currentTarget.value)} />
        </label>
        <AboutChoice label={t.leadsTo} none={t.nowhere} scope={guide.scope} value={about} onChange={setAbout} />
        <div class="buttons even">
          <button type="button" disabled={at <= 0} onClick={() => moveStep(store, guide, step, -1)}>
            <Icon name="up" /> {t.moveUp}
          </button>
          <button type="button" disabled={at >= steps.length - 1} onClick={() => moveStep(store, guide, step, 1)}>
            <Icon name="down" /> {t.moveDown}
          </button>
        </div>
        <button type="submit" class="primary wide below" disabled={!text.trim()}>
          {words.save}
        </button>
        <button type="button" class="danger wide below" onClick={remove}>
          {t.deleteStep}
        </button>
      </form>
    </Sheet>
  );
}

/** Someone new to call, or someone who's there, to change or delete. */
export function ContactSheet(props: { scope: string; about: string | null; contact?: Contact; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { contact, scope } = props;
  const t = words.contacts;
  const was = useAbout(scope, contact?.about ?? null);
  const [fields, setFields] = useState({
    name: contact?.name ?? "",
    role: contact?.role ?? "",
    phone: contact?.phone ?? "",
    email: contact?.email ?? "",
    about: contact ? contact.about : props.about,
  });
  const set = (changed: Partial<typeof fields>) => setFields({ ...fields, ...changed });
  const name = fields.name.trim();

  const save = () => {
    if (!name) return;
    const written = { ...fields, name, role: fields.role.trim(), phone: fields.phone.trim(), email: fields.email.trim() };
    if (contact) {
      const changed = changedIn(written, contact);
      if (Object.keys(changed).length > 0) store.update(contact, changed);
    } else store.create("contact", scope, { ...written, createdAt: Date.now() });
    props.onClose();
  };
  const remove = (contact: Contact) => {
    store.remove(contact);
    toast({ text: words.gone(contact.name), action: { label: words.undo, run: () => store.restore(contact) } });
    goBack(was?.href ?? `/p/${scope}`);
  };
  return (
    <Sheet title={contact ? t.editing : t.new} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={words.name} value={fields.name} max={maxLength.contact.name} onInput={(name) => set({ name })} />
        <Text label={t.role} value={fields.role} max={maxLength.contact.role} onInput={(role) => set({ role })} />
        <Text label={t.phone} kind="tel" value={fields.phone} max={maxLength.contact.phone} onInput={(phone) => set({ phone })} />
        <Text label={t.email} kind="email" value={fields.email} max={maxLength.contact.email} onInput={(email) => set({ email })} />
        <AboutChoice label={t.about} none={words.guides.wholeProperty} scope={scope} value={fields.about} onChange={(about) => set({ about })} />
        <button type="submit" class="primary wide" disabled={!name}>
          {contact ? words.save : t.create}
        </button>
        {contact && (
          <button type="button" class="danger wide below" onClick={() => remove(contact)}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}
