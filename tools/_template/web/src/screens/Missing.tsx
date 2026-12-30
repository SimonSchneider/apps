import { useApp } from "../ui/context.tsx";
import { Screen } from "../ui/widgets.tsx";

/** Shown for a list that was deleted or unshared, or hasn't synced yet, and for addresses that lead nowhere. */
export function Missing(props: { list?: boolean }) {
  const { status } = useApp();
  return (
    <Screen title="Not here" back="/">
      <p class="empty">{!props.list ? "This page doesn’t exist." : status === "syncing" ? "Looking for the list…" : "The list was deleted, or isn’t shared with you."}</p>
    </Screen>
  );
}
