import { Backups, usePasskeysOffered } from "platform/ui/account.tsx";
import { navigate } from "platform/ui/router.tsx";
import { useContext, useState } from "preact/hooks";
import { api, errorMessage, loginUrl } from "../api.ts";
import { Copy, Screen, Section } from "../ui/account.tsx";
import { StatusContext, useApp, useStore } from "../ui/context.tsx";
import { exportData, importData } from "../ui/files.ts";
import { Confirm, plural } from "../ui/widgets.tsx";

export function Account() {
  const app = useApp();
  const { user, show, toast, signOut } = app;
  const status = useContext(StatusContext);
  const waiting = useStore().unsyncedCount;
  const passkeys = usePasskeysOffered();
  const files = (
    <Section title="Backup files" text="A file with everything you logged, to keep or to bring here from somewhere else.">
      <button type="button" class="btn small" onClick={() => exportData(app)}>
        Export backup
      </button>
      <button type="button" class="btn small" onClick={() => importData(app)}>
        Import backup
      </button>
    </Section>
  );
  if (!user) {
    return (
      <Screen title="Account">
        <p class="hint">Your workouts are only on this device. With an account they sync to your other devices, and stay if you lose this one.</p>
        <a class="btn primary" href={loginUrl("/")}>
          Sign in
        </a>
        {files}
      </Screen>
    );
  }
  const leave = () => void signOut().catch((err) => toast(errorMessage(err)));
  return (
    <Screen title="Account">
      <div>
        <strong class="who">{user.name || "Your account"}</strong>
        <p class="hint">
          {waiting > 0
            ? `${plural(waiting, "change")} waiting to sync`
            : { synced: "Everything is synced", syncing: "Syncing…", offline: "Can’t reach the sync server", signedOut: "Signed out. What you log stays on this device until you sign in.", local: "" }[status]}
        </p>
      </div>
      {status === "signedOut" ? (
        <a class="btn primary" href={loginUrl()}>
          Sign in
        </a>
      ) : (
        <>
          {passkeys && (
            <button type="button" class="btn" onClick={() => navigate("/account/passkeys")}>
              Passkeys
              <small>Sign in on other devices, or remove a lost one</small>
            </button>
          )}
          {passkeys && <InviteSomeone />}
          <Backups />
        </>
      )}
      {files}
      <button
        type="button"
        class="btn ghost danger-text"
        onClick={() =>
          waiting > 0
            ? show(<Confirm question="Sign out now?" text={`${plural(waiting, "change")} on this device haven’t reached the server yet and will be lost.`} action="Sign out anyway" onConfirm={leave} />)
            : leave()
        }
      >
        Sign out
      </button>
    </Screen>
  );
}

function InviteSomeone() {
  const { toast } = useApp();
  const [link, setLink] = useState<string>();
  const invite = async () => {
    try {
      const { token } = await api.createAccountInvite();
      setLink(`${location.origin}/invite/${token}`);
    } catch (err) {
      toast(errorMessage(err));
    }
  };
  return (
    <Section title="Invite someone" text="They get an account of their own. You don’t see each other’s workouts.">
      {link ? (
        <Copy label="Invitation link" text="Send them this link. It makes one account." value={link} />
      ) : (
        <button type="button" class="btn small" onClick={() => void invite()}>
          Create an invitation
        </button>
      )}
    </Section>
  );
}
