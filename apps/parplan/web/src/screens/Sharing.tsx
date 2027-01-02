import { useState } from "preact/hooks";
import { maxLength } from "../schema.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { Leave, People } from "platform/ui/people.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { above, goBack } from "platform/ui/router.tsx";
import { Confirm, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** The plan itself: its name, who takes part in it, and deleting it. */
export function Sharing(props: { id: string }) {
  const plan = useStore().get("plan", props.id);
  return plan ? <SharingOf key={plan.id} plan={plan} /> : <Missing plan />;
}

function SharingOf({ plan }: { plan: Row<"plan"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const sharing = useSharing(plan.id, store, status);
  const [confirming, setConfirming] = useState(false);
  const isOwner = store.can("owner", plan.id);

  return (
    <Screen title="Planen" back={above(`/plans/${plan.id}`, "/plans/:id/:tab")}>
      <NameField label="Planens namn" value={plan.name} maxLength={maxLength.plan.name} disabled={!store.can("editor", plan.id)} onSave={(name) => store.update(plan, { name })} />

      <People sharing={sharing} name={plan.name} user={user?.id} />

      <div class="danger-zone">
        <Leave sharing={sharing} name={plan.name} user={user?.id} to="/plans" />
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming(true)}>
            Ta bort planen
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          title={`Ta bort ${plan.name}?`}
          text={status === "local" ? "Det går inte att ångra." : "Planen försvinner för alla som är med i den. Det går inte att ångra."}
          action="Ta bort"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            store.remove(plan);
            // Out of the plan, as by the arrows of this screen and of the plan: no step is left that leads back into it.
            goBack(`/plans/${plan.id}`, "/plans");
          }}
        />
      )}
    </Screen>
  );
}
