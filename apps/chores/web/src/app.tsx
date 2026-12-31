import { useMemo } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import { Passkeys } from "platform/ui/account.tsx";
import { match, usePath } from "platform/ui/router.tsx";
import { Invite } from "platform/ui/signin.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { Account } from "./screens/Account.tsx";
import { Chore } from "./screens/Chore.tsx";
import { ChoreHistory } from "./screens/ChoreHistory.tsx";
import { Chores } from "./screens/Chores.tsx";
import { History } from "./screens/History.tsx";
import { Import } from "./screens/Import.tsx";
import { Missing } from "./screens/Missing.tsx";
import { NewChore } from "./screens/NewChore.tsx";
import { Settings } from "./screens/Settings.tsx";
import { AppContext, type App as AppValue } from "./ui/context.tsx";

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
  if (path === "/") return <Chores />;
  if (path === "/new") return <NewChore />;
  if (path === "/history") return <History />;
  if (path === "/import") return <Import />;
  if ((params = match("/lists/:id", path))) return <Chores key={path} list={params["id"]!} />;
  if ((params = match("/lists/:id/new", path))) return <NewChore key={path} list={params["id"]!} />;
  if ((params = match("/lists/:id/history", path))) return <History key={path} list={params["id"]!} />;
  if ((params = match("/lists/:id/settings", path))) return <Settings key={path} id={params["id"]!} />;
  if ((params = match("/chores/:id", path))) return <Chore key={path} id={params["id"]!} />;
  if ((params = match("/chores/:id/history", path))) return <ChoreHistory key={path} id={params["id"]!} />;
  if (path === "/account") return <Account />;
  if (path === "/account/passkeys") return <Passkeys />;
  if ((params = match("/invite/:token", path))) return <Invite token={params["token"]!} onAccepted={props.onJoined} />;
  return <Missing />;
}
