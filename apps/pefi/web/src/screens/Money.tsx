import type { Row } from "platform/sync/store.ts";
import { Screen } from "../ui/widgets.tsx";

/** Salaries, transfers, bills and the budget, and what to move between your accounts on payday. Not built yet. */
export function Money(_: { economy: Row<"economy"> }) {
  return (
    <Screen title="Money">
      <p class="empty">Nothing here yet.</p>
    </Screen>
  );
}
