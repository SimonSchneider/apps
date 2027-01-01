import { Account as Shared } from "platform/ui/account.tsx";
import { useApp } from "../ui/context.tsx";

export function Account() {
  const app = useApp();
  return <Shared {...app} back={app.economy ? "/more" : "/"} />;
}
