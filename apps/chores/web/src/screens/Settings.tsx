import { useState } from "preact/hooks";
import { api, loginUrl, type Sharing as SharingInfo } from "../api.ts";
import { maxLength } from "../schema.gen.ts";
import type { Role } from "platform/sync/protocol.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { navigate } from "platform/ui/router.tsx";
import { Calendars } from "../ui/calendars.tsx";
import { Confirm, CopyLink, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

const roleNames: Record<Role, string> = { viewer: "Can view", editor: "Can edit", owner: "Owner" };

/** The name of a list, and who takes part in it. */
export function Settings(props: { id: string }) {
  const list = useStore().get("list", props.id);
  return list ? <SettingsOf key={list.id} list={list} /> : <Missing list />;
}

function SettingsOf({ list }: { list: Row<"list"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const { info, error, link, attempt, ...sharing } = useSharing<SharingInfo>(list.id, store, status);
  const [inviteAs, setInviteAs] = useState<Role>("editor");
  const [confirming, setConfirming] = useState<"delete" | "leave">();
  const isOwner = store.can("owner", list.id);

  const leave = async () => {
    setConfirming(undefined);
    if (await attempt(() => api.removeMember(list.id, user!.id))) navigate("/");
  };

  return (
    <Screen title="List settings" back={`/lists/${list.id}`}>
      <NameField label="Name of the list" value={list.name} maxLength={maxLength.list.name} disabled={!store.can("editor", list.id)} onSave={(name) => store.update(list, { name })} />

      <h2>People</h2>
      {status === "local" ? (
        <>
          <p class="lead">Sign in to invite others. You then see and change the same list, each on your own devices.</p>
          <a class="button primary wide" href={loginUrl()}>
            Sign in to share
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
                  {m.id === user?.id && " (you)"}
                </span>
                {isOwner && m.id !== user?.id ? (
                  <select
                    aria-label={`Access for ${m.name}`}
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
                    <option value="remove">Remove</option>
                  </select>
                ) : (
                  <span class="hint">{roleNames[m.role]}</span>
                )}
              </li>
            ))}
            {info?.invites.map((i) => (
              <li key={i.id}>
                <span>
                  Unused invitation ({roleNames[i.role].toLowerCase()})<small>Valid until {new Date(i.expiresAt).toLocaleDateString()}</small>
                </span>
                <button type="button" onClick={() => void sharing.cancelInvite(i.id)}>
                  Withdraw
                </button>
              </li>
            ))}
          </ul>
          {isOwner && (
            <div class="invite">
              <select aria-label="Access for the invited" value={inviteAs} onChange={(e) => setInviteAs(e.currentTarget.value as Role)}>
                <option value="editor">Can edit</option>
                <option value="viewer">Can only view</option>
              </select>
              <button type="button" class="primary" disabled={!info} onClick={() => void sharing.invite(inviteAs, `Join ${list.name} on Chores`)}>
                Invite someone
              </button>
            </div>
          )}
          {link && <CopyLink label="Invitation link" text="Send this link to one person. It works once, for a week." value={link} />}
          {info && <Calendars list={list.id} />}
        </>
      )}

      <div class="danger-zone">
        {info && info.members.length > 1 && (
          <button type="button" class="wide" onClick={() => setConfirming("leave")}>
            Leave the list
          </button>
        )}
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming("delete")}>
            Delete the list
          </button>
        )}
      </div>
      {confirming === "delete" && (
        <Confirm
          title={`Delete ${list.name}?`}
          text={status === "local" ? "This can’t be undone." : "It disappears for everyone in it. This can’t be undone."}
          action="Delete"
          onClose={() => setConfirming(undefined)}
          onConfirm={() => {
            store.remove(list);
            navigate("/");
          }}
        />
      )}
      {confirming === "leave" && (
        <Confirm title={`Leave ${list.name}?`} text="You need a new invitation to come back." action="Leave" onClose={() => setConfirming(undefined)} onConfirm={() => void leave()} />
      )}
    </Screen>
  );
}
