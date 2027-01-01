import { useMemo } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import { Passkeys } from "platform/ui/account.tsx";
import { Agents, Connect } from "platform/ui/agents.tsx";
import { match, usePath } from "platform/ui/router.tsx";
import { Invite } from "platform/ui/signin.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { Account } from "./screens/Account.tsx";
import { Missing } from "./screens/Missing.tsx";
import { NewPlan } from "./screens/NewPlan.tsx";
import { isTab, Planner } from "./screens/Planner.tsx";
import { Plans } from "./screens/Plans.tsx";
import { Rules } from "./screens/Rules.tsx";
import { Sharing } from "./screens/Sharing.tsx";
import { savedPlan } from "./session.ts";
import { AppContext, useStore, type App as AppValue } from "./ui/context.tsx";

export function App({ session }: { session: Session }) {
  const { user, store, signOut } = session;
  const status = useStatus(session);
  const value = useMemo<AppValue>(() => ({ user, store, status, toast: showToast, signOut }), [session, status]);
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
  if (path === "/account/assistants") return <Agents />;
  if (path === "/connect") return <Connect />;
  if ((params = match("/invite/:token", path))) return <Invite token={params["token"]!} onAccepted={props.onJoined} />;
  return <Missing />;
}

/** Goes right to the plan: the only one, or the one that was open last. */
function Home() {
  const plans = useStore().all("plan");
  const plan = plans.find((p) => p.id === savedPlan()) ?? (plans.length === 1 ? plans[0] : undefined);
  return plan ? <Planner key={plan.id} id={plan.id} tab="" /> : <Plans />;
}
