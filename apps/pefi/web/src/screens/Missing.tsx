import { Screen } from "../ui/widgets.tsx";

/** For addresses that lead nowhere. */
export function Missing() {
  return (
    <Screen title="Not here" back="/">
      <p class="empty">This page doesn’t exist.</p>
    </Screen>
  );
}
