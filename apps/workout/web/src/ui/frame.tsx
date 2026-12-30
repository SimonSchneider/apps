import type { ComponentChildren } from "preact";
import { useContext } from "preact/hooks";
import { Link, scrollIn } from "platform/ui/router.tsx";
import { useOutdated } from "platform/updates.ts";
import { loginUrl } from "../api.ts";
import { useWorkoutActions } from "./actions.ts";
import { StatusContext, useApp, useStore, useTraining } from "./context.tsx";
import { exportData, importData } from "./files.ts";
import { useWide } from "./wide.ts";
import { plural } from "./widgets.tsx";

// Above the tabs the page scrolls in a frame, see styles/dashboard.css.
scrollIn(() => document.querySelector(":has(> .tabs) > main"));

/** The parts of the app that can be gone to directly. */
export type Part = "" | "overview" | "session" | "exercises" | "routines";

/**
 * What's around a screen. Wide windows have a sidebar. Phones have tabs, unless
 * it's a screen of its own, such as a workout.
 */
export function Frame(props: { part?: Part | undefined; own?: boolean | undefined; children: ComponentChildren }) {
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
        <Notice />
        {children}
      </>
    );
  }
  const screen = (
    <>
      <Notice />
      {children}
      <Tabs part={part} />
    </>
  );
  return part === "" ? screen : <div class="dash">{screen}</div>;
}

/** Phone navigation, at the bottom of the home screen and the dashboard. */
export function Tabs({ part }: { part: Part | undefined }) {
  const tab = (href: string, name: Part, text: string) => (
    <Link href={href} aria-current={name === part ? "page" : undefined}>
      {text}
    </Link>
  );
  return (
    <nav class="tabs" aria-label="Main">
      {tab("/", "", "Log")}
      {tab("/overview", "overview", "Overview")}
      {tab("/session", "session", "Workouts")}
      {tab("/exercises", "exercises", "Exercises")}
    </nav>
  );
}

function Sidebar({ part }: { part: Part | undefined }) {
  const app = useApp();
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
        {active ? "Resume workout" : training.startLabel()}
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
        {link("/", "Overview", part === "" || part === "overview")}
        {link("/session", "Workouts", part === "session")}
        {link("/exercises", "Exercises", part === "exercises")}
        {link("/routines", "Routines", part === "routines")}
      </nav>
      <div class="side-foot">
        <Notice />
        <SyncLine />
        <button type="button" class="text-button" onClick={() => exportData(app)}>
          Export backup
        </button>
        <button type="button" class="text-button" onClick={() => importData(app)}>
          Import backup
        </button>
      </div>
    </aside>
  );
}

/** Whether everything has reached the server, and the way to the account. */
export function SyncLine() {
  const status = useContext(StatusContext);
  const waiting = useStore().unsyncedCount;
  return (
    <div class="sync" role="status">
      {status === "local" || status === "signedOut" ? (
        <a class="link" href={loginUrl("/")}>
          Sign in to sync
        </a>
      ) : (
        <>
          <span>{waiting ? `${plural(waiting, "change")} waiting to sync` : status === "offline" ? "Can’t reach the sync server" : "Synced"}</span>
          <Link class="link" href="/account">
            Account
          </Link>
        </>
      )}
    </div>
  );
}

/** What someone should know or do about the app itself. */
function Notice() {
  const store = useStore();
  const outdated = useOutdated();
  if (store.saveFailed) {
    return (
      <p class="notice" role="alert">
        <span>Some changes aren’t saved. Keep the app open until they are.</span>
        <button type="button" class="link" onClick={() => void store.retrySave()}>
          Try again
        </button>
      </p>
    );
  }
  if (outdated) {
    return (
      <p class="notice" role="status">
        <span>There’s a new version.</span>
        <button type="button" class="link" onClick={() => void store.saved().then(() => location.reload(), () => {})}>
          Update
        </button>
      </p>
    );
  }
  return null;
}
