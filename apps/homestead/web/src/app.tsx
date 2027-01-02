import { useMemo } from "preact/hooks";
import { useStatus } from "platform/session.ts";
import { sharedScreen } from "platform/ui/account.tsx";
import { match, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { Account } from "./screens/Account.tsx";
import { Contact } from "./screens/Contact.tsx";
import { Guests } from "./screens/Guests.tsx";
import { Guide } from "./screens/Guide.tsx";
import { Manual } from "./screens/Manual.tsx";
import { Map } from "./screens/Map.tsx";
import { Missing } from "./screens/Missing.tsx";
import type { Session } from "./session.ts";
import { Place } from "./screens/Place.tsx";
import { Plan } from "./screens/Plan.tsx";
import { Properties, Start } from "./screens/Properties.tsx";
import { Search } from "./screens/Search.tsx";
import { Property } from "./screens/Property.tsx";
import { LogEntry } from "./screens/LogEntry.tsx";
import { Shape } from "./screens/Shape.tsx";
import { Sharing } from "./screens/Sharing.tsx";
import { Task } from "./screens/Task.tsx";
import { Thing } from "./screens/Thing.tsx";
import { Log, Upkeep } from "./screens/Upkeep.tsx";
import { AppContext, type App as AppValue } from "./ui/context.tsx";

export function App({ session }: { session: Session }) {
  const { user, store, uploads, signOut } = session;
  const status = useStatus(session);
  const value = useMemo<AppValue>(() => ({ user, store, uploads, status, toast: showToast, signOut }), [session, status]);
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
  if (path === "/") return <Start />;
  if (path === "/properties") return <Properties />;
  if ((params = match("/p/:id", path))) return <Property key={path} id={params["id"]!} />;
  if ((params = match("/p/:id/search", path))) return <Search key={path} id={params["id"]!} />;
  if ((params = match("/p/:id/sharing", path))) return <Sharing key={path} id={params["id"]!} />;
  if ((params = match("/p/:id/guests", path))) return <Guests key={path} id={params["id"]!} />;
  if ((params = match("/p/:property/places/:id", path))) return <Place key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:id/map", path))) return <Map key={path} id={params["id"]!} />;
  if ((params = match("/p/:property/places/:id/shape", path))) return <Shape key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/places/:id/plan", path))) return <Plan key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/things/:id", path))) return <Thing key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/guides/:id", path))) return <Guide key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/manuals/:id", path))) return <Manual key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/contacts/:id", path))) return <Contact key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:id/upkeep", path))) return <Upkeep key={path} id={params["id"]!} />;
  if ((params = match("/p/:id/log", path))) return <Log key={path} id={params["id"]!} />;
  if ((params = match("/p/:property/tasks/:id", path))) return <Task key={path} property={params["property"]!} id={params["id"]!} />;
  if ((params = match("/p/:property/log/:id", path))) return <LogEntry key={path} property={params["property"]!} id={params["id"]!} />;
  return sharedScreen(path, { account: <Account />, onJoined: props.onJoined }) ?? <Missing />;
}
