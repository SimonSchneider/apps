import { Account as Shared } from "platform/ui/account.tsx";
import { useApp } from "../ui/context.tsx";

/** What every app has here. Add what's this app's own: entries as `rows`, and whole sections inside. */
export function Account() {
  return <Shared {...useApp()} />;
}
