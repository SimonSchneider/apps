// Who takes part in something that people share, and the way out of it: the
// same in every app, in its own look and words. The app's screen has what else
// belongs there, such as the name and deleting.
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { api, loginUrl } from "../api.ts";
import { app } from "../app.ts";
import type { Role } from "../sync/protocol.ts";
import { goBack } from "./router.tsx";
import type { useSharing } from "./sharing.ts";

interface Props {
  /** What useSharing knows about it. */
  sharing: ReturnType<typeof useSharing>;
  /** What it's called, for questions and invitations. */
  name: string;
  /** Who is using the app, unless it's without an account. */
  user: string | undefined;
}

/**
 * The members with their roles, unused invitations, and inviting someone.
 * Without an account, the way to one. Removing someone asks first, as they'd
 * need a new invitation. A role can be set back, so that doesn't.
 */
export function People({ sharing, name, user }: Props) {
  const { look, texts } = app;
  const { classes } = look;
  const t = texts.people!;
  const { info, scope } = sharing;
  const [inviteAs, setInviteAs] = useState<Role>("editor");
  const [removing, setRemoving] = useState<{ id: string; name: string }>();
  if (sharing.status === "local") {
    return (
      <>
        <h2>{t.title}</h2>
        <p class="lead">{t.local.text(scope.type)}</p>
        <a class={`${classes.link} ${classes.primary} wide`.trim()} href={loginUrl()}>
          {t.local.signIn}
        </a>
      </>
    );
  }
  const isOwner = scope.role === "owner";
  return (
    <>
      <h2>{t.title}</h2>
      {sharing.error && <p class="hint">{sharing.error}</p>}
      <ul class="rows" aria-label={t.title}>
        {info?.members.map((m) => (
          <li key={m.id}>
            <span>{m.id === user ? t.you(m.name) : m.name}</span>
            {isOwner && m.id !== user ? (
              <select
                aria-label={t.access(m.name)}
                value={m.role}
                onChange={(e) => {
                  const value = e.currentTarget.value as Role | "remove";
                  if (value !== "remove") return void sharing.setRole(m.id, value);
                  // Removing asks first, and until then the menu says what's true.
                  e.currentTarget.value = m.role;
                  setRemoving(m);
                }}
              >
                {(Object.keys(t.roles) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {t.roles[r]}
                  </option>
                ))}
                <option value="remove">{t.remove}</option>
              </select>
            ) : (
              <span class="hint">{t.roles[m.role]}</span>
            )}
          </li>
        ))}
        {info?.invites.map((i) => (
          <li key={i.id}>
            <span>
              {t.invitation(t.roles[i.role])}
              <small>{t.validUntil(look.date(i.expiresAt))}</small>
            </span>
            <button type="button" class={classes.row} onClick={() => void sharing.cancelInvite(i.id)}>
              {t.withdraw}
            </button>
          </li>
        ))}
      </ul>
      {isOwner && (
        <div class="invite">
          <select aria-label={t.inviteAs} value={inviteAs} onChange={(e) => setInviteAs(e.currentTarget.value as Role)}>
            <option value="editor">{t.roles.editor}</option>
            <option value="viewer">{t.roles.viewer}</option>
          </select>
          <button type="button" class={classes.primary} disabled={!info} onClick={() => void sharing.invite(inviteAs, t.subject(name))}>
            {t.invite}
          </button>
        </div>
      )}
      {sharing.link && <look.Copy {...t.link} what="link" value={sharing.link} />}
      {removing && (
        <look.Confirm
          {...t.removing}
          title={t.removing.title(removing.name, name)}
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            void sharing.remove(removing.id);
          }}
        />
      )}
    </>
  );
}

/** What someone who is leaving decides: go, perhaps after something else that has to work, or stay. */
export interface Leaving {
  leave: (first?: () => Promise<unknown>) => void;
  close: () => void;
}

/**
 * The button for leaving, which asks first and then goes to `to`. Nothing for
 * someone who can't leave: alone, or there by way of a household. The only
 * owner can't either, and reads what to do first, as the server would refuse.
 * `ask` is for an app with more to ask.
 */
export function Leave({ sharing, name, user, to, ask }: Props & { to: string; ask?: ((leaving: Leaving) => ComponentChildren) | undefined }) {
  const { look, texts } = app;
  const t = texts.people!;
  const { info, scope } = sharing;
  const [asking, setAsking] = useState(false);
  const me = info?.members.find((m) => m.id === user);
  if (!info || !me || info.members.length < 2) return null;
  if (me.role === "owner" && !info.members.some((m) => m !== me && m.role === "owner")) return <p class="hint">{t.onlyOwner(scope.type)}</p>;
  const close = () => setAsking(false);
  const leave: Leaving["leave"] = (first) => {
    close();
    const go = async () => {
      await first?.();
      await api.removeMember(scope.id, me.id);
    };
    // Out of what was left, as by the arrows of this screen and of the one it was opened from: no step is left that leads back into it.
    void sharing.attempt(go).then((left) => left && goBack(to, to));
  };
  return (
    <>
      <button type="button" class={look.classes.plain} onClick={() => setAsking(true)}>
        {t.leave(scope.type)}
      </button>
      {asking && (ask ? ask({ leave, close }) : <look.Confirm {...t.leaving} title={t.leaving.title(name)} onClose={close} onConfirm={() => leave()} />)}
    </>
  );
}
