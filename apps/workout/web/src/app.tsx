import { render, type ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { openSession as openShared, useStatus, type Session as SharedSession } from "platform/session.ts";
import { sharedScreen } from "platform/ui/account.tsx";
import { native } from "platform/native.ts";
import { navigate, onNavigate, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import type { User } from "./api.ts";
import { forgetHealth, Health } from "./health.ts";
import { Log } from "./log/log.ts";
import { adopt } from "./log/records.ts";
import { Account } from "./screens/Account.tsx";
import { Brought } from "./screens/Brought.tsx";
import { Exercises } from "./screens/Exercises.tsx";
import { Invite } from "./screens/Invite.tsx";
import { Overview } from "./screens/Overview.tsx";
import { AddToWorkout, PastWorkout } from "./screens/PastWorkout.tsx";
import { Pick } from "./screens/Pick.tsx";
import { AddToRoutine, EditRoutine, Routines } from "./screens/Routines.tsx";
import { Workout } from "./screens/Workout.tsx";
import { Workouts } from "./screens/Workouts.tsx";
import { forgetHome, saveHome } from "./start.ts";
import { bringOver, fillFrom, readBefore, type Before, type Brought as BroughtOver } from "./sync/before.ts";
import { forgetOpenWorkout, Training } from "./training.ts";
import { idIn } from "./ui/address.ts";
import { keepAwake, scheduleRestAlert } from "./ui/alerts.ts";
import { hideTip } from "./ui/charts.tsx";
import { AppContext, StatusContext, useApp, useTraining, type App as AppValue } from "./ui/context.tsx";
import { useTitle } from "./ui/widgets.tsx";
import { Frame, Tabs, type Part } from "./ui/frame.tsx";
import { isWide, useWide } from "./ui/wide.ts";

/** Besides what every app has: the training that's in the store. */
export interface Session extends SharedSession {
  training: Training;
  /** Saving workouts to Apple Health, in the app for iPhone. */
  health: Health | undefined;
  /** What came over from the app before this one, if anything did. */
  brought: BroughtOver | undefined;
  /** Whether a dialog is showing. */
  busy: boolean;
}

/** Opens the on-device data, and syncs it if someone is signed in. Works offline. */
export async function openSession(user: User | undefined): Promise<Session> {
  let before: Before;
  const session = await openShared(user, {
    adopt,
    async prepare(owner) {
      before = await readBefore(owner);
      await fillFrom(before, owner);
    },
    forget(user) {
      forgetHome();
      forgetOpenWorkout();
      forgetHealth(user);
    },
  });
  const training = new Training(new Log(session.store));
  const brought = await bringOver(before!, training.log, () => session.store.saved()).catch((err) => void console.error("couldn't bring over the old data", err));
  const ask = native("health");
  const health = ask && new Health(ask, training.log, session.owner);
  health?.follow(session.store);
  return Object.assign(session, { training, health, brought, busy: false });
}

export function App({ session }: { session: Session }) {
  const status = useStatus(session);
  const [dialog, setDialog] = useState<{ content: ComponentChildren } | undefined>(session.brought && { content: <Brought brought={session.brought} /> });
  session.busy = dialog !== undefined;

  const value = useMemo<AppValue>(() => {
    const toast = (text: string, undo?: () => void) => showToast({ text, action: undo && { label: "Undo", run: undo } });
    const { user, store, training, health } = session;
    return { user, store, training, health, log: training.log, toast, show: (content) => setDialog(content ? { content } : undefined), signOut: session.signOut };
  }, [session]);

  useEffect(() => {
    if (session.health) session.health.say = value.toast;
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
        <Toasts actionClass="toast-action" />
      </StatusContext.Provider>
    </AppContext.Provider>
  );
}

/** Keeps the start screen of a phone for static/start.js. */
function saveHomeScreen(session: Session, value: AppValue): void {
  if (isWide()) return;
  const page = document.createElement("div");
  render(
    <AppContext.Provider value={value}>
      <StatusContext.Provider value={!session.user ? "local" : "synced"}>
        <div class="dash">
          <Overview />
          <Tabs part="" />
        </div>
      </StatusContext.Provider>
    </AppContext.Provider>,
    page,
  );
  saveHome(session.owner, page.innerHTML);
  render(null, page);
}

function CurrentScreen() {
  const path = usePath();
  const { log } = useApp();
  const training = useTraining();
  const wide = useWide();
  const active = training.active();
  const working = !!active && (path === "/workout" || path === "/pick");
  /** The workout that a phone shows, to tell one that was just deleted here from an address that never was. */
  const shown = useRef<string>(undefined);
  useEffect(() => scheduleRestAlert(training));
  useEffect(() => keepAwake(working), [working]);

  const at = (part: Part, children: ComponentChildren) => (
    <Frame part={part}>
      <Named title={TITLES[part]}>{children}</Named>
    </Frame>
  );
  /** A screen that fills a phone, without the tabs. */
  const own = (children: ComponentChildren, part?: Part) => (
    <Frame own part={part} working={working}>
      {children}
    </Frame>
  );
  let id: string | undefined;
  if (path === "/") return at("", <Overview />);
  if (active && path === "/workout") return own(<Workout session={active} />);
  if (active && path === "/pick") return own(<Pick session={active} />);
  if (path === "/overview") return at("overview", <Overview />);
  if (path === "/session") return at("session", <Workouts />);
  if ((id = idIn("/session/:id", path))) {
    if (wide) return at("session", <Workouts id={id} />);
    const session = log.get("session", id);
    if (session) {
      shown.current = id;
      return own(<PastWorkout session={session} />);
    }
    // Deleted while it was on screen: the screen is being left, and its message with Undo stays.
    if (shown.current === id) return <GoHome quiet />;
  }
  if ((id = idIn("/session/:id/add", path))) {
    const session = log.get("session", id);
    if (wide) return at("session", <Workouts id={id} />);
    if (session?.endedAt) return own(<AddToWorkout session={session} />);
  }
  if (path === "/exercises") return at("exercises", <Exercises />);
  if ((id = idIn("/exercises/:id", path))) return at("exercises", <Exercises id={id} />);
  if (path === "/routines") return at("routines", <Routines />);
  if ((id = idIn("/routines/:id", path))) return own(<EditRoutine key={id} id={id} />, "routines");
  if ((id = idIn("/routines/:id/add", path))) return own(<AddToRoutine key={id} id={id} />, "routines");
  if (idIn("/invite/:id", path)) return own(<Invite />);
  const shared = sharedScreen(path, { account: <Account />, onJoined: () => {} });
  if (!shared) return <GoHome />;
  return path === "/account" ? at("account", shared) : own(shared, "account");
}

/** What the browser's tab and history call each part of the app. A screen that fills a phone has a bar at the top, which names it. */
const TITLES: Record<Part, string> = { "": "Workout", overview: "Overview", session: "Workouts", exercises: "Exercises", routines: "Routines", account: "Account" };

function Named(props: { title: string; children: ComponentChildren }) {
  useTitle(props.title);
  return <>{props.children}</>;
}

/**
 * For what isn't there, such as a workout that was deleted or is over. It leads home, and says so unless
 * that's no surprise: a workout that just ended, or (quiet) one that was deleted while it was on screen.
 */
function GoHome({ quiet = false }: { quiet?: boolean }) {
  const { toast } = useApp();
  useEffect(() => {
    const over = location.pathname === "/workout" || location.pathname === "/pick";
    navigate("/", { replace: true });
    if (!over && !quiet) toast("That page doesn’t exist");
  }, []);
  return null;
}
