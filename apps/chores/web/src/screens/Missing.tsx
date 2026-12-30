import { useApp } from "../ui/context.tsx";
import { Screen } from "../ui/widgets.tsx";

/** Shown for something that was deleted or unshared, or hasn't synced yet, and for addresses that lead nowhere. */
export function Missing(props: { list?: boolean; chore?: boolean }) {
  const { status } = useApp();
  const what = props.list ? "list" : props.chore ? "chore" : undefined;
  return (
    <Screen title="Not here" back="/">
      <p class="empty">{!what ? "This page doesn’t exist." : status === "syncing" ? `Looking for the ${what}…` : `The ${what} was deleted, or isn’t shared with you.`}</p>
    </Screen>
  );
}
