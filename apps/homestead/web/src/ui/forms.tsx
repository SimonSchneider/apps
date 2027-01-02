// The sheets in which a place or a thing is made and changed.
import { useState } from "preact/hooks";
import { goBack } from "platform/ui/router.tsx";
import { KINDS, kindOf, parentOf, withAllInside, type Kind, type Place, type Thing } from "../places.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { PlaceChoice, placeUrl } from "./parts.tsx";
import { Sheet } from "./widgets.tsx";

function Text(props: { label: string; value: string; max: number; date?: boolean; onInput: (value: string) => void }) {
  const input = { value: props.value, autocomplete: "off", onInput: (e: { currentTarget: HTMLInputElement }) => props.onInput(e.currentTarget.value) };
  return (
    <label class="field">
      <span>{props.label}</span>
      {props.date ? <input type="date" {...input} /> : <input maxLength={props.max} {...input} />}
    </label>
  );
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
    const facts = store.all("fact", scope).filter((fact) => about.has(fact.about ?? ""));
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
      // Only what they changed, so that what someone else changed meanwhile stays.
      const changed = Object.fromEntries(Object.entries(written).filter(([field, value]) => value !== thing[field as keyof typeof written]));
      if (Object.keys(changed).length > 0) store.update(thing, changed);
    } else store.create("thing", scope, { ...written, createdAt: Date.now() });
    props.onClose();
  };
  const remove = (thing: Thing) => {
    const place = store.get("place", thing.place ?? "");
    const facts = store.all("fact", scope).filter((fact) => fact.about === thing.id);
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
            <Text label={t.bought} date value={fields.bought} max={10} onInput={(bought) => set({ bought })} />
            <Text label={t.warrantyUntil} date value={fields.warrantyUntil} max={10} onInput={(warrantyUntil) => set({ warrantyUntil })} />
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
