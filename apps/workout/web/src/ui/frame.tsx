import type { ComponentChildren } from "preact";
import { useContext } from "preact/hooks";
import { englishBanner } from "platform/english.tsx";
import { Banner, type BannerTexts } from "platform/ui/banner.tsx";
import { Link, scrollIn } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { useWorkoutActions } from "./actions.ts";
import { StatusContext, useStore, useTraining } from "./context.tsx";
import { useWide } from "./wide.ts";
import { plural } from "./widgets.tsx";

// Above the tabs the page scrolls in a frame, see styles/dashboard.css.
scrollIn(() => document.querySelector(":has(> .tabs) > main"));

/** The parts of the app that can be gone to directly. */
export type Part = "" | "overview" | "session" | "exercises" | "routines" | "account";

/**
 * What's around a screen. Wide windows have a sidebar. Phones have tabs, unless
 * it's a screen of its own, such as a workout.
 */
export function Frame(props: { part?: Part | undefined; own?: boolean | undefined; working?: boolean | undefined; children: ComponentChildren }) {
  const { part, own, children } = props;
  if (useWide()) {
    return (
      <div class="dash">
        <Sidebar part={part} />
        {children}
      </div>
    );
  }
  if (own) {
    return (
      <>
        <Notice working={props.working} />
        {children}
      </>
    );
  }
  return (
    <div class="dash">
      <Notice />
      {children}
      {!isStart(part) && <Resume />}
      <Tabs part={part} />
    </div>
  );
}

/** The overview is where the app starts, and has an address of its own too. */
const isStart = (part: Part | undefined): boolean => part === "" || part === "overview";

/** The way back to the workout that's going on, above the tabs. The overview has it at the top, and wide windows in the sidebar. */
function Resume() {
  const active = useTraining().active();
  const { resume } = useWorkoutActions();
  if (!active) return null;
  return (
    <div class="resume">
      <button type="button" class="button main" onClick={resume}>
        Resume workout
      </button>
    </div>
  );
}

/** What the tabs show above their words, drawn in a square of 24. */
const ICONS = {
  overview: "M4 20V11M10 20V4M16 20v-7M22 20H2",
  workouts: "M4 6h16v14H4zM4 11h16M8 3v4M16 3v4",
  exercises: "M7 6v12M17 6v12M3.5 9v6M20.5 9v6M7 12h10",
  routines: "M9 6h12M9 12h12M9 18h12M3.5 6h1M3.5 12h1M3.5 18h1",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5a7.5 7.5 0 0 1 15 0",
};

/** Phone navigation, at the bottom: the same parts as in the sidebar, in the same order. */
export function Tabs({ part }: { part: Part | undefined }) {
  const tab = (href: string, icon: keyof typeof ICONS, text: string, on: boolean) => (
    <Link href={href} aria-current={on ? "page" : undefined}>
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      <span>{text}</span>
    </Link>
  );
  return (
    <nav class="tabs" aria-label="Main">
      {tab("/", "overview", "Overview", isStart(part))}
      {tab("/session", "workouts", "Workouts", part === "session")}
      {tab("/exercises", "exercises", "Exercises", part === "exercises")}
      {tab("/routines", "routines", "Routines", part === "routines")}
      {tab("/account", "account", "Account", part === "account")}
    </nav>
  );
}

function Sidebar({ part }: { part: Part | undefined }) {
  const training = useTraining();
  const actions = useWorkoutActions();
  const active = training.active();
  const others = training.otherStarts();
  const link = (href: string, text: string, on: boolean) => (
    <Link href={href} class="nav-link" aria-current={on ? "page" : undefined}>
      {text}
    </Link>
  );
  return (
    <aside class="side">
      <div class="brand">
        <img src="/icon.svg" alt="" width={28} height={28} />
        Workout
      </div>
      <button type="button" class="button main" onClick={() => (active ? actions.resume() : actions.start())}>
        <span>{active ? "Resume workout" : training.startLabel()}</span>
      </button>
      {active ? (
        <button type="button" class="text-button discard" onClick={() => actions.discard(active)}>
          Discard workout
        </button>
      ) : (
        others.length > 0 && (
          <div class="other-starts">
            {others.map(({ label, routine }) => (
              <button key={routine?.id ?? ""} type="button" class="text-button cut" onClick={() => actions.start(routine)}>
                {routine ? `Start ${label}` : "Start without routine"}
              </button>
            ))}
          </div>
        )
      )}
      <nav aria-label="Main">
        {link("/", "Overview", isStart(part))}
        {link("/session", "Workouts", part === "session")}
        {link("/exercises", "Exercises", part === "exercises")}
        {link("/routines", "Routines", part === "routines")}
      </nav>
      <div class="side-foot">
        <Notice />
        <SyncLine />
        {link("/account", "Account", part === "account")}
      </div>
    </aside>
  );
}

/** Whether everything has reached the server, or the way to an account. */
export function SyncLine() {
  const status = useContext(StatusContext);
  const waiting = useStore().unsyncedCount;
  // The notice says that, on every screen.
  if (status === "signedOut") return null;
  return (
    <div class="sync" role="status">
      {status === "local" ? (
        <a class="link" href={loginUrl("/")}>
          Sign in to sync
        </a>
      ) : (
        <span>{waiting ? `${plural(waiting, "change")} waiting to sync` : status === "offline" ? "Can’t reach the sync server" : "Synced"}</span>
      )}
    </div>
  );
}

/**
 * What someone should know or do about the app itself. On a phone it's above
 * the screen, so while a workout is logged it only says what can't wait: the
 * Log button is pressed without looking, and mustn't move.
 */
function Notice(props: { working?: boolean | undefined }) {
  return <Banner class="notice" actionClass="link" store={useStore()} status={useContext(StatusContext)} texts={props.working ? urgent : notice} />;
}

// Whoever was signed out is told on every screen, as what they log stays on this device until they sign in again.
// That the server can't be reached is less urgent: the overview and the sidebar say so, see SyncLine.
const notice: BannerTexts = { ...englishBanner("Workout"), offline: undefined };
const urgent: BannerTexts = { ...notice, signedOut: undefined };
