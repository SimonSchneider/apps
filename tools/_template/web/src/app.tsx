import { useMemo } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import { sharedScreen } from "platform/ui/account.tsx";
import { match, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { Account } from "./screens/Account.tsx";
import { List } from "./screens/List.tsx";
import { Lists } from "./screens/Lists.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Sharing } from "./screens/Sharing.tsx";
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
  if (path === "/") return <Lists />;
  if ((params = match("/lists/:id", path))) return <List key={path} id={params["id"]!} />;
  if ((params = match("/lists/:id/sharing", path))) return <Sharing key={path} id={params["id"]!} />;
  return sharedScreen(path, { account: <Account />, onJoined: props.onJoined }) ?? <Missing />;
}
