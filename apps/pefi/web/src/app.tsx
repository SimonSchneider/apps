import type { FunctionComponent } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useStatus, type Session } from "platform/session.ts";
import type { Row } from "platform/sync/store.ts";
import { sharedScreen } from "platform/ui/account.tsx";
import { useChanges } from "platform/ui/hooks.ts";
import { match, navigate, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { keepForecastsIn } from "./forecast/device.ts";
import { siteIcons } from "./icons/device.ts";
import { openEconomy } from "./model/economy.ts";
import { Account } from "./screens/Account.tsx";
import { AccountPage } from "./screens/accounts/AccountPage.tsx";
import { Accounts } from "./screens/accounts/Accounts.tsx";
import { Balances, BalancesTable } from "./screens/Balances.tsx";
import { Economies } from "./screens/Economies.tsx";
import { Future } from "./screens/Future.tsx";
import { FutureDates } from "./screens/future/dates/Dates.tsx";
import { EventPage } from "./screens/future/events/EventPage.tsx";
import { ForecastPage } from "./screens/future/forecast/Forecast.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Money } from "./screens/Money.tsx";
import { Budget } from "./screens/money/budget/Budget.tsx";
import { Cashflows } from "./screens/money/cashflows/Cashflows.tsx";
import { Payday } from "./screens/money/payday/Payday.tsx";
import { TransferPage } from "./screens/money/transfers/TransferPage.tsx";
import { Transfers } from "./screens/money/transfers/Transfers.tsx";
import { BillAccountPage } from "./screens/money/bills/BillAccountPage.tsx";
import { BillPage } from "./screens/money/bills/BillPage.tsx";
import { Bills } from "./screens/money/bills/Bills.tsx";
import { Salaries } from "./screens/money/salaries/Salaries.tsx";
import { SalaryPage } from "./screens/money/salaries/SalaryPage.tsx";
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
  // Finished forecasts and the icons of websites are kept in the database of whoever uses the app, which is deleted when they sign out.
  useMemo(() => {
    keepForecastsIn(session.storage);
    siteIcons.keepIn(session.storage, session.user !== undefined);
  }, [session]);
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
  if (path === "/money/payday") return <InEconomy screen={Payday} />;
  if (path === "/money/transfers" || path === "/money/transfers/new") return <InEconomy screen={Transfers} />;
  if (match("/money/transfers/:id", path)) return <InEconomy screen={TransferPage} />;
  if (path === "/money/budget") return <InEconomy screen={Budget} />;
  if (path === "/money/cashflows") return <InEconomy screen={Cashflows} />;
  if (path === "/money/salaries" || path === "/money/salaries/new") return <InEconomy screen={Salaries} />;
  if (match("/money/salaries/:id", path)) return <InEconomy screen={SalaryPage} />;
  if (path === "/money/bills" || path === "/money/bills/new" || path === "/money/bills/item/new") return <InEconomy screen={Bills} />;
  if (match("/money/bills/item/:id", path)) return <InEconomy screen={BillPage} />;
  if (match("/money/bills/:id", path)) return <InEconomy screen={BillAccountPage} />;
  // The Events are on Future itself: the place above an Event's page, for whoever shortens its address.
  if (path === "/future/events") return <Elsewhere to="/future" />;
  if (path === "/future" || path === "/future/events/new") return <InEconomy screen={Future} />;
  if (path === "/future/special-dates") return <InEconomy screen={FutureDates} />;
  if (path === "/future/forecast") return <InEconomy screen={ForecastPage} />;
  if (match("/future/events/:id", path)) return <InEconomy screen={EventPage} />;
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
  if ((params = match("/open/:id", path))) return <Open id={params["id"]!} />;
  return sharedScreen(path, { account: <Account />, onJoined: props.onJoined }) ?? <Missing />;
}

/** A screen about the economy that is open. Without one, this is where people start. */
function InEconomy({ screen: Screen }: { screen: FunctionComponent<{ economy: Row<"economy"> }> }) {
  const { economy } = useApp();
  return economy ? <Screen key={economy.id} economy={economy} /> : <Start />;
}

/** An address without a screen of its own, which leads to the screen that has what it names. */
function Elsewhere({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return null;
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
