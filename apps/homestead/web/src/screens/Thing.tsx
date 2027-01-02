import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { pathName } from "../places.ts";
import { buildingOf, floorIn, hasPlan, planOf, spotOf } from "../plans.ts";
import { isEmpty, plotOf } from "../plot.ts";
import { shapeOf } from "../shapes.ts";
import { useStore } from "../ui/context.tsx";
import { ContactSheet, GuideSheet, ThingSheet } from "../ui/forms.tsx";
import { FloorPlan } from "../ui/floor.tsx";
import { PropertyMap } from "../ui/map.tsx";
import { aboveThing, Facts, Note, placeUrl, Related } from "../ui/parts.tsx";
import { Manuals } from "../ui/manuals.tsx";
import { Photos } from "../ui/photos.tsx";
import { UpkeepHere } from "../ui/upkeep.tsx";
import { Icon, Screen, useWide } from "../ui/widgets.tsx";
import { day, words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** Something in a place: what it is, and what's good to know about it. */
export function Thing({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const [sheet, setSheet] = useState<"edit" | "guide" | "contact">();
  const wide = useWide();
  const close = () => setSheet(undefined);
  const thing = store.get("thing", id);
  if (!thing || thing.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.thing;
  const places = store.all("place", property);
  const place = places.find((p) => p.id === thing.place);
  const canEdit = store.can("editor", property);
  const spot = spotOf(places, thing);
  const building = buildingOf(places, place);
  const plot = plotOf(store, property);
  const plan = building && planOf(store, building);
  const map = spot && plan ? (
    <FloorPlan plan={plan} floor={floorIn(plan, spot.floor)} here={id} />
  ) : spot || (building && shapeOf(building)) ? (
    <PropertyMap property={property} plot={plot} selected={spot ? id : building!.id} />
  ) : undefined;
  const toPlan = building ? `${placeUrl(building)}/plan?${spot ? `floor=${spot.floor}` : "adjust"}` : `/p/${property}/map`;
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
      beside={map}
      back={aboveThing(store, thing)}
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
      {spot && !wide && map}
      {spot ? (
        (building || canEdit) && (
          <Link href={toPlan} class="leads">
            {building ? words.plan.title : words.map.adjust}
          </Link>
        )
      ) : (
        canEdit && ((plan && hasPlan(plan)) || (!building && !isEmpty(plot))) && (
          <Link href={toPlan} class="leads">
            {building ? words.plan.show : words.map.show}
          </Link>
        )
      )}
      <Facts about={id} scope={property} />
      <UpkeepHere about={thing} />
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
