import { useState } from "preact/hooks";
import { kindOf, parentOf, placesIn, wayTo } from "../places.ts";
import { isEmpty, plotOf } from "../shapes.ts";
import { useStore } from "../ui/context.tsx";
import { ContactSheet, GuideSheet, PlaceSheet, ThingSheet } from "../ui/forms.tsx";
import { PropertyMap, usePlot } from "../ui/map.tsx";
import { Facts, Note, PlaceRows, placeUrl, Related, ThingRows } from "../ui/parts.tsx";
import { Manuals } from "../ui/manuals.tsx";
import { Photos } from "../ui/photos.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { ShapeRow } from "./Shape.tsx";

/** A building, a room or an area: the places in it, its things, and what's good to know about it. */
export function Place({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const [sheet, setSheet] = useState<"place" | "thing" | "edit" | "guide" | "contact">();
  const plot = usePlot(property, (property) => plotOf(store, property));
  const place = store.get("place", id);
  if (!place || place.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.place;
  const places = store.all("place", property);
  const above = parentOf(places, place);
  const inside = placesIn(places, id);
  const things = store.all("thing", property).filter((thing) => thing.place === id);
  const canEdit = store.can("editor", property);
  const close = () => setSheet(undefined);
  const way = [place, ...wayTo(places, place).toReversed()];
  return (
    <Screen
      beside={!isEmpty(plot) && <PropertyMap property={property} plot={plot} selected={way.find((p) => plot.buildings.some((b) => b.place.id === p.id))?.id ?? id} />}
      title={place.name}
      back={above ? placeUrl(above) : `/p/${property}`}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setSheet("edit")}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      {above && <p class="way">{wayTo(places, place).map((p) => p.name).join(" › ")}</p>}
      {canEdit && kindOf(place) === "building" && (
        <ul class="rows first">
          <ShapeRow place={place} />
        </ul>
      )}
      {(inside.length > 0 || canEdit) && <h2>{t.placesHere}</h2>}
      <PlaceRows places={inside} />
      {canEdit && (
        <button type="button" class="wide" onClick={() => setSheet("place")}>
          <Icon name="plus" /> {t.newHere}
        </button>
      )}
      <h2>{t.things}</h2>
      {things.length === 0 && <p class="lead">{t.noThings}</p>}
      <ThingRows things={things} />
      {canEdit && (
        <button type="button" class="primary wide" onClick={() => setSheet("thing")}>
          <Icon name="plus" /> {t.newThing}
        </button>
      )}
      <Facts about={id} scope={property} />
      <Photos about={id} scope={property} />
      <Manuals about={id} scope={property} />
      <Note key={id} row={place} />
      <Related about={id} scope={property} onNew={setSheet} />
      {sheet === "place" && <PlaceSheet scope={property} inside={id} onClose={close} />}
      {sheet === "thing" && <ThingSheet scope={property} place={id} onClose={close} />}
      {sheet === "guide" && <GuideSheet scope={property} about={id} onClose={close} />}
      {sheet === "contact" && <ContactSheet scope={property} about={id} onClose={close} />}
      {sheet === "edit" && <PlaceSheet scope={property} inside={place.inside} place={place} onClose={close} />}
    </Screen>
  );
}
