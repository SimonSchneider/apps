import { useState } from "preact/hooks";
import { api, loginUrl, type Sharing as SharingInfo } from "../api.ts";
import { maxLength } from "../schema.gen.ts";
import type { Role } from "platform/sync/protocol.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { navigate } from "platform/ui/router.tsx";
import { Confirm, CopyLink, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

const roleNames: Record<Role, string> = { viewer: "Kan se", editor: "Kan ändra", owner: "Ägare" };

/** The name of a plan, and who takes part in it. */
export function Sharing(props: { id: string }) {
  const plan = useStore().get("plan", props.id);
  return plan ? <SharingOf key={plan.id} plan={plan} /> : <Missing plan />;
}

function SharingOf({ plan }: { plan: Row<"plan"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const { info, error, link, attempt, ...sharing } = useSharing<SharingInfo>(plan.id, store, status);
  const [inviteAs, setInviteAs] = useState<Role>("editor");
  const [confirming, setConfirming] = useState<"delete" | "leave">();
  const isOwner = store.can("owner", plan.id);

  const leave = async () => {
    setConfirming(undefined);
    if (await attempt(() => api.removeMember(plan.id, user!.id))) navigate("/plans");
  };

  return (
    <Screen title="Dela planen" back={`/plans/${plan.id}`}>
      <NameField label="Planens namn" value={plan.name} maxLength={maxLength.plan.name} disabled={!store.can("editor", plan.id)} onSave={(name) => store.update(plan, { name })} />

      <h2>Personer</h2>
      {status === "local" ? (
        <>
          <p class="lead">Logga in för att bjuda in den andra föräldern. Ni ser och ändrar då samma plan, var och en på sina enheter.</p>
          <a class="button primary wide" href={loginUrl()}>
            Logga in för att dela
          </a>
        </>
      ) : (
        <>
          {error && <p class="hint">{error}</p>}
          <ul class="rows">
            {info?.members.map((m) => (
              <li key={m.id}>
                <span>
                  {m.name}
                  {m.id === user?.id && " (du)"}
                </span>
                {isOwner && m.id !== user?.id ? (
                  <select
                    aria-label={`Behörighet för ${m.name}`}
                    value={m.role}
                    onChange={(e) => {
                      const value = e.currentTarget.value as Role | "remove";
                      void (value === "remove" ? sharing.remove(m.id) : sharing.setRole(m.id, value));
                    }}
                  >
                    {(Object.keys(roleNames) as Role[]).map((r) => (
                      <option key={r} value={r}>
                        {roleNames[r]}
                      </option>
                    ))}
                    <option value="remove">Ta bort</option>
                  </select>
                ) : (
                  <span class="hint">{roleNames[m.role]}</span>
                )}
              </li>
            ))}
            {info?.invites.map((i) => (
              <li key={i.id}>
                <span>
                  Oanvänd inbjudan ({roleNames[i.role].toLowerCase()})<small>Gäller till {new Date(i.expiresAt).toLocaleDateString("sv-SE")}</small>
                </span>
                <button type="button" onClick={() => void sharing.cancelInvite(i.id)}>
                  Ta tillbaka
                </button>
              </li>
            ))}
          </ul>
          {isOwner && (
            <div class="invite">
              <select aria-label="Den inbjudna" value={inviteAs} onChange={(e) => setInviteAs(e.currentTarget.value as Role)}>
                <option value="editor">Kan ändra</option>
                <option value="viewer">Kan bara se</option>
              </select>
              <button type="button" class="primary" disabled={!info} onClick={() => void sharing.invite(inviteAs, `Planera ${plan.name} i Parplan`)}>
                Bjud in någon
              </button>
            </div>
          )}
          {link && <CopyLink label="Inbjudningslänk" text="Skicka länken till en person. Den fungerar en gång, i en vecka." value={link} />}
        </>
      )}

      <div class="danger-zone">
        {info && info.members.length > 1 && (
          <button type="button" class="wide" onClick={() => setConfirming("leave")}>
            Lämna planen
          </button>
        )}
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming("delete")}>
            Ta bort planen
          </button>
        )}
      </div>
      {confirming === "delete" && (
        <Confirm
          title={`Ta bort ${plan.name}?`}
          text={status === "local" ? "Det går inte att ångra." : "Planen försvinner för alla som är med i den. Det går inte att ångra."}
          action="Ta bort"
          onClose={() => setConfirming(undefined)}
          onConfirm={() => {
            store.remove(plan);
            navigate("/plans");
          }}
        />
      )}
      {confirming === "leave" && (
        <Confirm title={`Lämna ${plan.name}?`} text="Du behöver en ny inbjudan för att komma tillbaka." action="Lämna" onClose={() => setConfirming(undefined)} onConfirm={() => void leave()} />
      )}
    </Screen>
  );
}
