import type { Row } from "platform/sync/store.ts";
import { Screen } from "../ui/widgets.tsx";

/** Net worth, assets, liabilities and the monthly budget, with the history and the forecast in one chart. Not built yet. */
export function Overview(_: { economy: Row<"economy"> }) {
  return (
    <Screen title="Overview">
      <p class="empty">Nothing here yet.</p>
    </Screen>
  );
}
