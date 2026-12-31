import { useState } from "preact/hooks";
import { errorMessage, loginUrl } from "../api.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Backups, usePasskeysOffered } from "platform/ui/account.tsx";
import { Link } from "platform/ui/router.tsx";
import { Confirm, count, Icon, Screen } from "../ui/widgets.tsx";

export function Account() {
  const { user, status, economy, signOut, toast } = useApp();
  const waiting = useStore().unsyncedCount;
  const [confirming, setConfirming] = useState(false);
  const passkeys = usePasskeysOffered();
  if (!user || status === "local") {
    return (
      <Screen title="Account" back={economy ? "/more" : "/"}>
        <p class="lead">Your economy is only on this device. With an account, it syncs to your other devices, and you can share it.</p>
        <a class="button primary wide" href={loginUrl("/")}>
          Sign in
        </a>
      </Screen>
    );
  }
  const leave = () => signOut().catch((err) => toast({ text: errorMessage(err) }));
  return (
    <Screen title="Account" back={economy ? "/more" : "/"}>
      <ul class="rows">
        <li>
          <span>
            {user.name}
            {user.email && <small>{user.email}</small>}
          </span>
        </li>
        <li>
          <span>Sync</span>
          <span class="hint">
            {waiting > 0
              ? `${count(waiting, "change")} waiting`
              : { synced: "Everything is synced", syncing: "Syncing…", offline: "Offline", signedOut: "Signed out" }[status]}
          </span>
        </li>
        {passkeys && (
          <li>
            <Link href="/account/passkeys" class="row-link">
              <span>
                Passkeys
                <small>Sign in on other devices, or remove one you lost</small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        )}
      </ul>
      <Backups />
      <button type="button" class="wide" onClick={() => (waiting > 0 ? setConfirming(true) : void leave())}>
        Sign out
      </button>
      {confirming && (
        <Confirm
          title="Sign out now?"
          text={`${count(waiting, "change")} on this device haven’t reached the server yet, and will be lost.`}
          action="Sign out anyway"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void leave();
          }}
        />
      )}
    </Screen>
  );
}
