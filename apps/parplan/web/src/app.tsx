import { useEffect, useMemo, useState } from "preact/hooks";
import { data } from "./data.ts";
import { api, type User } from "./api.ts";
import { Account } from "./screens/Account.tsx";
import { Invite } from "./screens/Invite.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Passkeys } from "./screens/Passkeys.tsx";
import { NewPlan } from "./screens/NewPlan.tsx";
import { isTab, Planner } from "./screens/Planner.tsx";
import { Plans } from "./screens/Plans.tsx";
import { Rules } from "./screens/Rules.tsx";
import { Sharing } from "./screens/Sharing.tsx";
import { forgetUser, savedPlan, saveUser } from "./session.ts";
import { LiveSync } from "platform/sync/live.ts";
import { adoptLocal, LOCAL } from "./sync/local.ts";
import { databaseName, Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { AppContext, useStore, type App as AppValue } from "./ui/context.tsx";
import { match, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { count } from "./ui/widgets.tsx";

/** Everything that lives as long as the app is open for one user, or for nobody in particular. */
export interface Session {
  user: User | undefined;
  storage: Storage;
  store: Store;
  live: LiveSync | undefined;
  channel: BroadcastChannel;
  /** Set by the app once it's on screen. */
  onStatus: (status: SyncStatus) => void;
}

/** Opens the on-device data, and syncs it if someone is signed in. Works offline. */
export async function openSession(user: User | undefined): Promise<Session> {
  const owner = user?.id ?? LOCAL;
  const storage = await Storage.open(data, owner);
  if (user) await adoptLocal(storage);
  const channel = new BroadcastChannel(databaseName(data, owner));
  const store = await Store.open(owner, storage, channel);
  const live =
    user &&
    new LiveSync(
      {
        store,
        transport: api,
        eventsUrl: "/api/events",
        onStatus: (status) => session.onStatus(status),
        onRejected: (r) => showToast({ text: `${count(r.length, "ändring", "ändringar")} kunde inte sparas, troligen för att din behörighet har ändrats.` }),
        onWrongUser: () => void switchUser(),
      },
      channel,
    );
  const session: Session = { user, storage, store, live, channel, onStatus: () => {} };
  store.onSaveError = () => showToast({ text: "Ändringar kunde inte sparas. Kontrollera att det finns ledigt utrymme på enheten." });
  channel.addEventListener("message", (e) => {
    if (e.data === "signed out" || e.data === "adopted") location.reload();
    // LiveSync does this when there is one.
    else if (e.data === "changed" && !live) void store.reload();
  });
  return session;
}

/** Someone else signed in. Starts over with their data. */
async function switchUser(): Promise<void> {
  saveUser(await api.me());
  location.reload();
}

async function signOut(session: Session): Promise<void> {
  if (!session.user) return;
  // A sync meanwhile may find that the session has ended. They know, and it isn't done yet.
  const { onStatus } = session;
  session.onStatus = () => {};
  try {
    await api.logout();
  } catch (err) {
    session.onStatus = onStatus;
    throw err;
  }
  forgetUser();
  session.channel.postMessage("signed out");
  session.storage.close();
  await Storage.delete(data, session.user.id);
  location.href = "/";
}

export function App({ session }: { session: Session }) {
  const [status, setStatus] = useState<SyncStatus | "local">(session.user ? "syncing" : "local");
  useEffect(() => {
    session.onStatus = setStatus;
    session.live?.start();
  }, [session]);
  const value = useMemo<AppValue>(() => ({ user: session.user, store: session.store, status, toast: showToast, signOut: () => signOut(session) }), [session, status]);
  return (
    <AppContext.Provider value={value}>
      <CurrentScreen onJoined={() => session.live?.request()} />
      <Toasts />
    </AppContext.Provider>
  );
}

function CurrentScreen(props: { onJoined: () => void }) {
  const path = usePath();
  let params: Record<string, string> | undefined;
  if (path === "/") return <Home />;
  if (path === "/plans") return <Plans />;
  if (path === "/new") return <NewPlan />;
  if (path === "/rules") return <Rules />;
  if ((params = match("/plans/:id", path))) return <Planner key={params["id"]} id={params["id"]!} tab="" />;
  if ((params = match("/plans/:id/sharing", path))) return <Sharing key={path} id={params["id"]!} />;
  if ((params = match("/plans/:id/:tab", path)) && isTab(params["tab"]!)) return <Planner key={params["id"]} id={params["id"]!} tab={params["tab"]} />;
  if (path === "/account") return <Account />;
  if (path === "/account/passkeys") return <Passkeys />;
  if ((params = match("/invite/:token", path))) return <Invite token={params["token"]!} onAccepted={props.onJoined} />;
  return <Missing />;
}

/** Goes right to the plan: the only one, or the one that was open last. */
function Home() {
  const plans = useStore().all("plan");
  const plan = plans.find((p) => p.id === savedPlan()) ?? (plans.length === 1 ? plans[0] : undefined);
  return plan ? <Planner key={plan.id} id={plan.id} tab="" /> : <Plans />;
}
