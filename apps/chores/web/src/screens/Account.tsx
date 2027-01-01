import { Account as Shared, AccountRow } from "platform/ui/account.tsx";
import { Link } from "platform/ui/router.tsx";
import { useApp } from "../ui/context.tsx";

export function Account() {
  const app = useApp();
  return (
    <Shared {...app} rows={<AccountRow href="/import" title="Import" text="From the old app, Chore Tracker" />}>
      {app.status === "local" && (
        <Link href="/import" class="button wide below">
          Import from the old app
        </Link>
      )}
    </Shared>
  );
}
