import { useLayoutEffect, useMemo, useState } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import { sharedScreen } from "platform/ui/account.tsx";
import { cameBack, match, navigate, usePath } from "platform/ui/router.tsx";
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
  return sharedScreen(path, { account: <Account />, onJoined: props.onJoined }) ?? <Missing />;
}

/**
 * Where the app opens. It goes right to the plan, the only one or the one that
 * was open last, and else to all of them. Either has an address of its own, so
 * that nothing leads back here to find something else than was left. Only with
 * no plans at all it stays, as those of someone who has just signed in are on
 * their way. Whoever comes back to that finds the plans, and not the plan that
 * was made from here once more.
 */
function Home() {
  const plans = useStore().all("plan");
  const [back] = useState(cameBack);
  const plan = back ? undefined : (plans.find((p) => p.id === savedPlan()) ?? (plans.length === 1 ? plans[0] : undefined));
  const to = plan ? `/plans/${plan.id}` : back || plans.length > 0 ? "/plans" : undefined;
  useLayoutEffect(() => {
    if (to) navigate(to, { replace: true });
  }, [to]);
  return plan ? <Planner key={plan.id} id={plan.id} tab="" /> : <Plans />;
}
