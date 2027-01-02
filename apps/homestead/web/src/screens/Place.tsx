import { useState } from "preact/hooks";
import type { Store } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { kindOf, parentOf, placesIn, wayTo, type Place as PlaceRow } from "../places.ts";
import { isEmpty, plotOf } from "../shapes.ts";
import { buildingOf, floorIn, planOf, roomOf, type Floor, type Plan } from "../plans.ts";
import { useStore } from "../ui/context.tsx";
import { ContactSheet, GuideSheet, PlaceSheet, ThingSheet } from "../ui/forms.tsx";
import { FloorPlan } from "../ui/floor.tsx";
import { PropertyMap, usePlot } from "../ui/map.tsx";
import { Facts, Note, PlaceRows, placeUrl, Related, ThingRows } from "../ui/parts.tsx";
import { Manuals } from "../ui/manuals.tsx";
import { Photos } from "../ui/photos.tsx";
import { UpkeepHere } from "../ui/upkeep.tsx";
import { Icon, Screen, useWide } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { PlanRow } from "./Plan.tsx";
import { ShapeRow } from "./Shape.tsx";

/** The plan that a room is on, if it's drawn. */
function drawnRoom(store: Store, place: PlaceRow): { plan: Plan; floor: Floor } | undefined {
  const building = roomOf(place) && buildingOf(store.all("place", place.scope), place);
  if (!building) return undefined;
  const plan = planOf(store, building);
  return { plan, floor: floorIn(plan, roomOf(place)!.floor) };
}

/** A building, a room or an area: the places in it, its things, and what's good to know about it. */
export function Place({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const wide = useWide();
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
  const room = drawnRoom(store, place);
  const close = () => setSheet(undefined);
  const way = [place, ...wayTo(places, place).toReversed()];
  return (
    <Screen
      beside={room ? <FloorPlan {...room} here={id} /> : !isEmpty(plot) && <PropertyMap property={property} plot={plot} selected={way.find((p) => plot.buildings.some((b) => b.place.id === p.id))?.id ?? id} />}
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
      {kindOf(place) === "building" && (
        <ul class="rows first">
          {canEdit && <ShapeRow place={place} />}
          <PlanRow place={place} />
        </ul>
      )}
      {room && !wide && (
        <div class="first">
          <Link href={`${placeUrl(room.plan.building)}/plan?floor=${room.floor.floor}`} class="leads">
            {words.plan.title}
          </Link>
        </div>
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
      <UpkeepHere about={place} />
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
