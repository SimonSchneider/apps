import { useState } from "preact/hooks";
import { maxLength } from "../schema.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { Leave, People } from "platform/ui/people.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { navigate } from "platform/ui/router.tsx";
import { Confirm, Screen } from "../ui/widgets.tsx";

/** The economy itself: its name, who takes part in it, and deleting it. */
export function Sharing({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const sharing = useSharing(economy.id, store, status);
  const [confirming, setConfirming] = useState(false);
  const isOwner = store.can("owner", economy.id);

  return (
    <Screen title="Economy and sharing" back="/more">
      <NameField label="Name of the economy" value={economy.name} maxLength={maxLength.economy.name} disabled={!store.can("editor", economy.id)} onSave={(name) => store.update(economy, { name })} />

      <People sharing={sharing} name={economy.name} user={user?.id} />

      <div class="danger-zone">
        <Leave sharing={sharing} name={economy.name} user={user?.id} to="/" />
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming(true)}>
            Delete the economy
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          title={`Delete ${economy.name}?`}
          text={status === "local" ? "Everything in it is deleted. This can’t be undone." : "Everything in it is deleted, for everyone who takes part. This can’t be undone."}
          action="Delete"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            store.remove(economy);
            navigate("/");
          }}
        />
      )}
    </Screen>
  );
}
