import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { useStore } from "../ui/context.tsx";
import { ContactSheet, GuideSheet, ThingSheet } from "../ui/forms.tsx";
import { Facts, Note, pathName, placeUrl, Related } from "../ui/parts.tsx";
import { Manuals } from "../ui/manuals.tsx";
import { Photos } from "../ui/photos.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { day, words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** Something in a place: what it is, and what's good to know about it. */
export function Thing({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const [sheet, setSheet] = useState<"edit" | "guide" | "contact">();
  const close = () => setSheet(undefined);
  const thing = store.get("thing", id);
  if (!thing || thing.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.thing;
  const places = store.all("place", property);
  const place = places.find((p) => p.id === thing.place);
  const canEdit = store.can("editor", property);
  const about: [string, string][] = [
    [t.make, thing.make],
    [t.model, thing.model],
    [t.serial, thing.serial],
    [t.bought, day(thing.bought)],
    [t.warrantyUntil, day(thing.warrantyUntil)],
  ];
  return (
    <Screen
      title={thing.name}
      back={place ? placeUrl(place) : `/p/${property}`}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setSheet("edit")}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      <dl class="facts about">
        {place && (
          <div>
            <dt>{t.place}</dt>
            <dd>
              <Link href={placeUrl(place)}>{pathName(places, place)}</Link>
            </dd>
          </div>
        )}
        {about.map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      <Facts about={id} scope={property} />
      <Photos about={id} scope={property} />
      <Manuals about={id} scope={property} />
      <Note key={id} row={thing} />
      <Related about={id} scope={property} onNew={setSheet} />
      {sheet === "edit" && <ThingSheet scope={property} place={thing.place} thing={thing} onClose={close} />}
      {sheet === "guide" && <GuideSheet scope={property} about={id} onClose={close} />}
      {sheet === "contact" && <ContactSheet scope={property} about={id} onClose={close} />}
    </Screen>
  );
}
