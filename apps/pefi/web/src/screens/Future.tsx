import type { Row } from "platform/sync/store.ts";
import { Screen } from "../ui/widgets.tsx";

/** Events, special dates and the forecast. Not built yet. */
export function Future(_: { economy: Row<"economy"> }) {
  return (
    <Screen title="Future">
      <p class="empty">Nothing here yet.</p>
    </Screen>
  );
}
