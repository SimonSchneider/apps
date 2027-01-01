import { useState } from "preact/hooks";
import { errorMessage, loginUrl } from "../api.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Backups, usePasskeysOffered } from "platform/ui/account.tsx";
import { Files } from "platform/ui/files.tsx";
import { Link } from "platform/ui/router.tsx";
import { Confirm, count, Icon, Screen } from "../ui/widgets.tsx";

export function Account() {
  const { user, status, signOut, toast } = useApp();
  const store = useStore();
  const waiting = store.unsyncedCount;
  const [confirming, setConfirming] = useState(false);
  const passkeys = usePasskeysOffered();
  if (!user || status === "local") {
    return (
      <Screen title="Account" back="/">
        <p class="lead">Your lists are only on this device. With an account, they sync to your other devices, and you can share them.</p>
        <a class="button primary wide" href={loginUrl("/")}>
          Sign in
        </a>
        <Link href="/import" class="button wide below">
          Import from the old app
        </Link>
        <Files store={store} />
      </Screen>
    );
  }
  const leave = () => signOut().catch((err) => toast({ text: errorMessage(err) }));
  return (
    <Screen title="Account" back="/">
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
        <li>
          <Link href="/import" class="row-link">
            <span>
              Import
              <small>From the old app, Chore Tracker</small>
            </span>
            <Icon name="next" />
          </Link>
        </li>
      </ul>
      <Files store={store} />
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
