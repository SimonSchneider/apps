import { useEffect, useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { placesIn, unplaced } from "../places.ts";
import { useStore } from "../ui/context.tsx";
import { PlaceSheet } from "../ui/forms.tsx";
import { PlaceRows, ThingRows } from "../ui/parts.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { remember } from "./Properties.tsx";

/** A property: its buildings and the areas around them. */
export function Property({ id }: { id: string }) {
  const store = useStore();
  const [adding, setAdding] = useState(false);
  const property = store.get("property", id);
  useEffect(() => {
    if (property) remember(id);
  }, [id, !property]);
  if (!property) return <Missing thing />;
  const t = words.property;
  const places = store.all("place", id);
  const loose = unplaced(places, store.all("thing", id));
  const canEdit = store.can("editor", id);
  return (
    <Screen
      title={property.name}
      back="/properties"
      action={
        <Link href={`/p/${id}/sharing`} class="icon-button" aria-label={t.settings}>
          <Icon name="share" />
        </Link>
      }
    >
      {!canEdit && <p class="lead">{words.viewOnly}</p>}
      <h2>{t.places}</h2>
      {places.length === 0 && <p class="lead">{t.noPlaces}</p>}
      <PlaceRows places={placesIn(places, null)} />
      {canEdit && (
        <button type="button" class="primary wide" onClick={() => setAdding(true)}>
          <Icon name="plus" /> {t.newPlace}
        </button>
      )}
      {loose.length > 0 && (
        <>
          <h2>{t.unplaced}</h2>
          <ThingRows things={loose} />
        </>
      )}
      {adding && <PlaceSheet scope={id} inside={null} onClose={() => setAdding(false)} />}
    </Screen>
  );
}
