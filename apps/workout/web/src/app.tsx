import { render, type ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { LiveSync } from "platform/sync/live.ts";
import { databaseName, Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { navigate, onNavigate, usePath } from "platform/ui/router.tsx";
import { api, type User } from "./api.ts";
import { data } from "./data.ts";
import { Log } from "./log/log.ts";
import { Account, Passkeys } from "./screens/Account.tsx";
import { Brought } from "./screens/Brought.tsx";
import { Exercises } from "./screens/Exercises.tsx";
import { Home } from "./screens/Home.tsx";
import { Invite } from "./screens/Invite.tsx";
import { Overview } from "./screens/Overview.tsx";
import { PastWorkout } from "./screens/PastWorkout.tsx";
import { Pick } from "./screens/Pick.tsx";
import { AddToRoutine, EditRoutine, Routines } from "./screens/Routines.tsx";
import { Workout } from "./screens/Workout.tsx";
import { Workouts } from "./screens/Workouts.tsx";
import { forgetUser, saveUser } from "./session.ts";
import { forgetHome, saveHome } from "./start.ts";
import { bringOver, fillFrom, readBefore, type Brought as BroughtOver } from "./sync/before.ts";
import { adoptLocal, LOCAL } from "./sync/local.ts";
import { Training } from "./training.ts";
import { idIn } from "./ui/address.ts";
import { keepAwake, scheduleRestAlert } from "./ui/alerts.ts";
import { hideTip } from "./ui/charts.tsx";
import { AppContext, StatusContext, useApp, useTraining, type App as AppValue, type Toast } from "./ui/context.tsx";
import { Frame, Tabs, type Part } from "./ui/frame.tsx";
import { isWide, useWide } from "./ui/wide.ts";
import { plural, ToastView } from "./ui/widgets.tsx";

/** Everything that lives as long as the app is open for one user, or for nobody in particular. */
export interface Session {
  user: User | undefined;
  storage: Storage;
  store: Store;
  training: Training;
  live: LiveSync | undefined;
  channel: BroadcastChannel;
  /** What came over from the app before this one, if anything did. */
  brought: BroughtOver | undefined;
  /** Set by the app once it's on screen. */
  onStatus: (status: SyncStatus) => void;
  toast: (text: string) => void;
  /** Whether a message or a dialog is showing. */
  busy: boolean;
}

/** Opens the on-device data, and syncs it if someone is signed in. Works offline. */
export async function openSession(user: User | undefined): Promise<Session> {
  const owner = user?.id ?? LOCAL;
  const storage = await Storage.open(data, owner);
  if (user) await adoptLocal(storage, user.id);
  const before = await readBefore(owner);
  await fillFrom(before, owner);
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
        onRejected: (r) => session.toast(`The server didn’t take ${plural(r.length, "change")}`),
        onWrongUser: () => void switchUser(),
      },
      channel,
    );
  const training = new Training(new Log(store));
  const brought = await bringOver(before, training.log, () => store.saved()).catch((err) => void console.error("couldn't bring over the old data", err));
  const session: Session = { user, storage, store, training, live, channel, brought, onStatus: () => {}, toast: () => {}, busy: false };
  store.onSaveError = () => session.toast("Could not save. Is storage full or blocked?");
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
  forgetHome();
  session.channel.postMessage("signed out");
  session.storage.close();
  await Storage.delete(data, session.user.id);
  location.href = "/";
}

const TOAST = 2600;
const TOAST_WITH_UNDO = 10_000;
const HOME_CARDS = 10; // more than fit on a phone

export function App({ session }: { session: Session }) {
  const [status, setStatus] = useState<SyncStatus | "local">(session.user ? "syncing" : "local");
  const [toast, setToast] = useState<Toast>();
  const [dialog, setDialog] = useState<{ content: ComponentChildren } | undefined>(session.brought && { content: <Brought brought={session.brought} /> });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  session.busy = toast !== undefined || dialog !== undefined;

  const value = useMemo<AppValue>(() => {
    const show = (text: string, undo?: () => void) => {
      clearTimeout(timer.current);
      setToast({ text, undo });
      timer.current = setTimeout(() => setToast(undefined), undo ? TOAST_WITH_UNDO : TOAST);
    };
    session.toast = show;
    const { user, store, training } = session;
    return { user, store, training, log: training.log, toast: show, show: (content) => setDialog(content ? { content } : undefined), signOut: () => signOut(session) };
  }, [session]);

  useEffect(() => {
    session.onStatus = setStatus;
    session.live?.start();
    onNavigate(() => {
      setDialog(undefined);
      hideTip();
    });
    const save = () => saveHomeScreen(session, value);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && save());
    setTimeout(save, 1000); // in case the app is killed without being hidden first
  }, [session]);

  // It's the same as long as the session is, so messages and dialogs don't draw it again.
  const screen = useMemo(() => <CurrentScreen />, [session]);
  return (
    <AppContext.Provider value={value}>
      <StatusContext.Provider value={status}>
        {screen}
        {dialog?.content}
        {toast && <ToastView toast={toast} onClose={() => setToast(undefined)} />}
      </StatusContext.Provider>
    </AppContext.Provider>
  );
}

/** Keeps the home screen for static/start.js. */
function saveHomeScreen(session: Session, value: AppValue): void {
  if (isWide()) return;
  const page = document.createElement("div");
  render(
    <AppContext.Provider value={value}>
      <StatusContext.Provider value={!session.user ? "local" : "synced"}>
        <Home limit={HOME_CARDS} />
        <Tabs part="" />
      </StatusContext.Provider>
    </AppContext.Provider>,
    page,
  );
  saveHome(session.user?.id ?? LOCAL, page.innerHTML);
  render(null, page);
}

function CurrentScreen() {
  const path = usePath();
  const { log } = useApp();
  const training = useTraining();
  const wide = useWide();
  const active = training.active();
  const working = !!active && (path === "/workout" || path === "/pick");
  useEffect(() => scheduleRestAlert(training));
  useEffect(() => keepAwake(working), [working]);

  const at = (part: Part, children: ComponentChildren) => <Frame part={part}>{children}</Frame>;
  /** A screen that fills a phone, without the tabs. */
  const own = (children: ComponentChildren, part?: Part) => (
    <Frame own part={part}>
      {children}
    </Frame>
  );
  let id: string | undefined;
  if (path === "/") return at("", wide ? <Overview /> : <Home />);
  if (active && path === "/workout") return own(<Workout session={active} />);
  if (active && path === "/pick") return own(<Pick session={active} />);
  if (path === "/overview") return at("overview", <Overview />);
  if (path === "/session") return at("session", <Workouts />);
  if ((id = idIn("/session/:id", path))) {
    if (wide) return at("session", <Workouts id={id} />);
    const session = log.get("session", id);
    if (session) return own(<PastWorkout session={session} />);
  }
  if (path === "/exercises") return at("exercises", <Exercises />);
  if ((id = idIn("/exercises/:id", path))) return at("exercises", <Exercises id={id} />);
  if (path === "/routines") return own(<Routines />, "routines");
  if ((id = idIn("/routines/:id", path))) return own(<EditRoutine key={id} id={id} />, "routines");
  if ((id = idIn("/routines/:id/add", path))) return own(<AddToRoutine key={id} id={id} />, "routines");
  if (path === "/account") return own(<Account />);
  if (path === "/account/passkeys") return own(<Passkeys />);
  if (idIn("/invite/:id", path)) return own(<Invite />);
  return <GoHome />;
}

/** For what isn't there, such as a workout that was deleted or is over. */
function GoHome() {
  useEffect(() => navigate("/", { replace: true }), []);
  return null;
}
