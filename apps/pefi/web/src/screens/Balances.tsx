import type { Row } from "platform/sync/store.ts";
import { Screen } from "../ui/widgets.tsx";
import { CheckIn } from "./balances/CheckIn.tsx";
import { BalanceTable } from "./balances/Table.tsx";
import { Tabs } from "./balances/Tabs.tsx";

/** Every account with its last balance, and where you type the new one. */
export function Balances({ economy }: { economy: Row<"economy"> }) {
  return (
    <Screen title="Balances" roomy>
      <Tabs />
      <CheckIn economy={economy} />
    </Screen>
  );
}

/** Every balance there is: dates down and accounts across. */
export function BalancesTable({ economy }: { economy: Row<"economy"> }) {
  return (
    <Screen title="Balances" roomy>
      <Tabs />
      <BalanceTable economy={economy} />
    </Screen>
  );
}
