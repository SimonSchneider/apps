import { useApp } from "../ui/context.tsx";
import { Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";

/** Shown for what was deleted or unshared, or hasn't synced yet, and for addresses that lead nowhere. */
export function Missing(props: { thing?: boolean; back?: string }) {
  const { status } = useApp();
  const t = words.missing;
  return (
    <Screen title={t.title} back={props.back ?? "/properties"}>
      <p class="empty">{!props.thing ? t.page : status === "syncing" ? t.looking : t.gone}</p>
    </Screen>
  );
}
