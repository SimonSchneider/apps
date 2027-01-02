import { useEffect, useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import { placesIn, unplaced } from "../places.ts";
import { useStore } from "../ui/context.tsx";
import { ContactSheet, GuideSheet, PlaceSheet } from "../ui/forms.tsx";
import { AllGuides, ContactRows, PlaceRows, ThingRows } from "../ui/parts.tsx";
import { UpkeepLink } from "../ui/upkeep.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { remember } from "./Properties.tsx";

/** A property: its buildings and the areas around them. */
export function Property({ id }: { id: string }) {
  const store = useStore();
  const [adding, setAdding] = useState<"place" | "guide" | "contact">();
  const property = store.get("property", id);
  useEffect(() => {
    if (property) remember(id);
  }, [id, !property]);
  if (!property) return <Missing thing />;
  const t = words.property;
  const places = store.all("place", id);
  const loose = unplaced(places, store.all("thing", id));
  const canEdit = store.can("editor", id);
  const guides = store.all("guide", id);
  const contacts = store.all("contact", id);
  const close = () => setAdding(undefined);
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
      <UpkeepLink scope={id} />
      <h2>{t.places}</h2>
      {places.length === 0 && <p class="lead">{t.noPlaces}</p>}
      <PlaceRows places={placesIn(places, null)} />
      {canEdit && (
        <button type="button" class="primary wide" onClick={() => setAdding("place")}>
          <Icon name="plus" /> {t.newPlace}
        </button>
      )}
      {loose.length > 0 && (
        <>
          <h2>{t.unplaced}</h2>
          <ThingRows things={loose} />
        </>
      )}
      {(guides.length > 0 || canEdit) && <h2>{words.guides.title}</h2>}
      {guides.length === 0 && canEdit && <p class="lead">{words.guides.text}</p>}
      <AllGuides scope={id} />
      {canEdit && (
        <button type="button" class="wide" onClick={() => setAdding("guide")}>
          <Icon name="plus" /> {words.guides.new}
        </button>
      )}
      {(contacts.length > 0 || canEdit) && <h2>{words.contacts.title}</h2>}
      {contacts.length === 0 && canEdit && <p class="lead">{words.contacts.text}</p>}
      {/* Those for one place or thing are there, and here too: whoever needs a plumber looks here. */}
      <ContactRows contacts={contacts} />
      {canEdit && (
        <button type="button" class="wide" onClick={() => setAdding("contact")}>
          <Icon name="plus" /> {words.contacts.new}
        </button>
      )}
      {adding === "place" && <PlaceSheet scope={id} inside={null} onClose={close} />}
      {adding === "guide" && <GuideSheet scope={id} about={null} onClose={close} />}
      {adding === "contact" && <ContactSheet scope={id} about={null} onClose={close} />}
    </Screen>
  );
}
