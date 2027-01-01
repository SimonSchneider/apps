import { Account as Shared } from "platform/ui/account.tsx";
import { useApp } from "../ui/context.tsx";

export function Account() {
  return <Shared {...useApp()} />;
}
