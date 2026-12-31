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
import { AccountPage } from "./screens/accounts/AccountPage.tsx";
import { Accounts } from "./screens/accounts/Accounts.tsx";
import { Balances, BalancesTable } from "./screens/Balances.tsx";
import { Economies } from "./screens/Economies.tsx";
import { Future } from "./screens/Future.tsx";
import { Import } from "./screens/Import.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Money } from "./screens/Money.tsx";
import { More } from "./screens/More.tsx";
import { Overview } from "./screens/Overview.tsx";
import { Currency } from "./screens/settings/Currency.tsx";
import { Export } from "./screens/settings/Export.tsx";
import { Fields } from "./screens/settings/Fields.tsx";
import { ForecastSettings } from "./screens/settings/ForecastSettings.tsx";
import { AccountTypes, Categories } from "./screens/settings/Groups.tsx";
import { onOwnComputer } from "./screens/settings/local.ts";
import { SpecialDates } from "./screens/settings/SpecialDates.tsx";
import { YearlyParams } from "./screens/settings/YearlyParams.tsx";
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
  if (path === "/balances/table") return <InEconomy screen={BalancesTable} />;
  if (path === "/balances/accounts" || path === "/balances/accounts/new") return <InEconomy screen={Accounts} />;
  if (match("/balances/accounts/:id", path)) return <InEconomy screen={AccountPage} />;
  if (path === "/money") return <InEconomy screen={Money} />;
  if (path === "/future") return <InEconomy screen={Future} />;
  if (path === "/more") return <InEconomy screen={More} />;
  if (path === "/more/sharing") return <InEconomy screen={Sharing} />;
  if (path === "/more/account-types") return <InEconomy screen={AccountTypes} />;
  if (path === "/more/categories") return <InEconomy screen={Categories} />;
  if (path === "/more/special-dates") return <InEconomy screen={SpecialDates} />;
  if (path === "/more/yearly-parameters") return <InEconomy screen={YearlyParams} />;
  if (path === "/more/currency") return <InEconomy screen={Currency} />;
  if (path === "/more/forecast") return <InEconomy screen={ForecastSettings} />;
  if (path === "/more/export") return <InEconomy screen={Export} />;
  // The kit's sampler writes made-up rows, so everywhere else this address leads nowhere.
  if (path === "/more/fields" && onOwnComputer()) return <InEconomy screen={Fields} />;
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
