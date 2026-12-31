import type { FunctionComponent } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import type { Row } from "platform/sync/store.ts";
import { Passkeys } from "platform/ui/account.tsx";
import { useChanges } from "platform/ui/hooks.ts";
import { match, navigate, usePath } from "platform/ui/router.tsx";
import { Invite } from "platform/ui/signin.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { openEconomy } from "./model/economy.ts";
import { Account } from "./screens/Account.tsx";
import { Balances } from "./screens/Balances.tsx";
import { Economies } from "./screens/Economies.tsx";
import { Future } from "./screens/Future.tsx";
import { Import } from "./screens/Import.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Money } from "./screens/Money.tsx";
import { More } from "./screens/More.tsx";
import { Overview } from "./screens/Overview.tsx";
import { Sharing } from "./screens/Sharing.tsx";
import { Start } from "./screens/Start.tsx";
import { choose, chosen } from "./ui/chosen.ts";
import { AppContext, useApp, type App as AppValue } from "./ui/context.tsx";

export function App({ session }: { session: Session }) {
  const { user, signOut } = session;
  const store = useChanges(session.store);
  const status = useStatus(session);
  const [wanted, setWanted] = useState(chosen);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (status !== "syncing") setSettled(true);
  }, [status]);
  const looking = !settled && status === "syncing";
  const economy = openEconomy(store, wanted);
  const open = (economyId: string) => {
    choose(economyId);
    setWanted(economyId);
  };
  const value = useMemo<AppValue>(() => ({ user, store, status, economy, looking, open, toast: showToast, signOut }), [session, status, economy, looking]);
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
  if (path === "/") return <InEconomy screen={Overview} />;
  if (path === "/balances") return <InEconomy screen={Balances} />;
  if (path === "/money") return <InEconomy screen={Money} />;
  if (path === "/future") return <InEconomy screen={Future} />;
  if (path === "/more") return <InEconomy screen={More} />;
  if (path === "/more/sharing") return <InEconomy screen={Sharing} />;
  if (path === "/more/economies") return <Economies />;
  // Also for the first economy, which the import then makes.
  if (path === "/more/import") return <Import />;
  if ((params = match("/open/:id", path))) return <Open id={params["id"]!} />;
  if (path === "/account") return <Account />;
  if (path === "/account/passkeys") return <Passkeys />;
  if ((params = match("/invite/:token", path))) return <Invite token={params["token"]!} onAccepted={props.onJoined} />;
  return <Missing />;
}

/** A screen about the economy that is open. Without one, this is where people start. */
function InEconomy({ screen: Screen }: { screen: FunctionComponent<{ economy: Row<"economy"> }> }) {
  const { economy } = useApp();
  return economy ? <Screen key={economy.id} economy={economy} /> : <Start />;
}

/** Where an invitation leads: the economy that was just joined, which may not be here yet. */
function Open({ id }: { id: string }) {
  const { open } = useApp();
  useEffect(() => {
    open(id);
    navigate("/", { replace: true });
  }, [id]);
  return null;
}
