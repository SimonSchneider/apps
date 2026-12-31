import type { Row } from "platform/sync/store.ts";
import { Screen } from "../ui/widgets.tsx";

/** Every account with its last balance, and where you type the new one. Not built yet. */
export function Balances(_: { economy: Row<"economy"> }) {
  return (
    <Screen title="Balances">
      <p class="empty">Nothing here yet.</p>
    </Screen>
  );
}
