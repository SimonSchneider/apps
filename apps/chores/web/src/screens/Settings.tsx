import { useState } from "preact/hooks";
import { maxLength } from "../schema.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { Leave, People } from "platform/ui/people.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { goBack } from "platform/ui/router.tsx";
import { Calendars } from "../ui/calendars.tsx";
import { Confirm, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** The name of a list, and who takes part in it. */
export function Settings(props: { id: string }) {
  const list = useStore().get("list", props.id);
  return list ? <SettingsOf key={list.id} list={list} /> : <Missing list />;
}

function SettingsOf({ list }: { list: Row<"list"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const sharing = useSharing(list.id, store, status);
  const [confirming, setConfirming] = useState(false);
  const isOwner = store.can("owner", list.id);

  return (
    <Screen title="List settings" back={`/lists/${list.id}`}>
      <NameField label="Name of the list" value={list.name} maxLength={maxLength.list.name} disabled={!store.can("editor", list.id)} onSave={(name) => store.update(list, { name })} />

      <People sharing={sharing} name={list.name} user={user?.id} />
      {status !== "local" && sharing.info && <Calendars list={list.id} />}

      <div class="danger-zone">
        <Leave sharing={sharing} name={list.name} user={user?.id} to="/" />
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming(true)}>
            Delete the list
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          title={`Delete ${list.name}?`}
          text={status === "local" ? "This can’t be undone." : "It disappears for everyone in it. This can’t be undone."}
          action="Delete"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            store.remove(list);
            // Back to the list it was opened from, which is gone too, so the lists take its place.
            goBack("/", "/");
          }}
        />
      )}
    </Screen>
  );
}
