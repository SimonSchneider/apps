import { useState } from "preact/hooks";
import { maxLength } from "../schema.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { Leave, People } from "platform/ui/people.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { Link, navigate } from "platform/ui/router.tsx";
import { Confirm, Screen } from "../ui/widgets.tsx";
import { CURRENCIES, currencyOf } from "../upkeep.ts";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** The name of a property, and who takes part in it. */
export function Sharing(props: { id: string }) {
  const property = useStore().get("property", props.id);
  return property ? <SharingOf key={property.id} property={property} /> : <Missing thing />;
}

function SharingOf({ property }: { property: Row<"property"> }) {
  const t = words.property;
  const store = useStore();
  const { user, status } = useApp();
  const sharing = useSharing(property.id, store, status);
  const [confirming, setConfirming] = useState(false);
  const currency = currencyOf(property);
  const isOwner = store.can("owner", property.id);

  return (
    <Screen title={t.settings} back={`/p/${property.id}`}>
      <NameField label={t.nameOf} value={property.name} maxLength={maxLength.property.name} disabled={!store.can("editor", property.id)} onSave={(name) => store.update(property, { name })} />

      <label class="field">
        <span>{words.log.currency}</span>
        <select value={currency} disabled={!store.can("editor", property.id)} onChange={(e) => store.update(property, { currency: e.currentTarget.value })}>
          {[...new Set([...CURRENCIES, currency])].map((code) => (
            <option key={code}>{code}</option>
          ))}
        </select>
      </label>

      <People sharing={sharing} name={property.name} user={user?.id} />

      {store.can("editor", property.id) && (
        <>
          <h2>{words.guests.title}</h2>
          <p class="lead">{words.guests.text}</p>
          <Link href={`/p/${property.id}/guests`} class="button wide">
            {words.guests.open}
          </Link>
        </>
      )}

      <Link href="/properties" class="button wide below">
        {t.all}
      </Link>

      <div class="danger-zone">
        <Leave sharing={sharing} name={property.name} user={user?.id} to="/properties" />
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming(true)}>
            {t.delete}
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          title={t.deleting.title(property.name)}
          text={status === "local" ? t.deleting.local : t.deleting.shared}
          action={t.deleting.action}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            store.remove(property);
            navigate("/properties");
          }}
        />
      )}
    </Screen>
  );
}
