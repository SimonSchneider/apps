import { Link } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { createEconomy } from "../model/economy.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Screen } from "../ui/widgets.tsx";

/** What a new economy is called until someone names it, under More. */
export const FIRST_NAME = "My economy";

/** Where people start: there is no economy yet, on this device or in the account. */
export function Start() {
  const store = useStore();
  const { status, looking, open } = useApp();
  // Making one now could give the account two.
  if (looking) {
    return (
      <Screen title="Pefi">
        <p class="empty">Looking for your economy…</p>
      </Screen>
    );
  }
  return (
    <Screen title="Pefi">
      <div class="empty start">
        <img src="/icon.svg" alt="" width="88" height="88" />
        <p>Your accounts, what comes in and goes out, and where it is heading. It works offline, and you can share it.</p>
        <button type="button" class="primary" onClick={() => open(createEconomy(store, FIRST_NAME))}>
          Start empty
        </button>
        <Link href="/more/import" class="button">
          Import from pefigo
        </Link>
        {status === "local" && (
          <a class="hint" href={loginUrl("/")}>
            Sign in, if you have an account
          </a>
        )}
      </div>
    </Screen>
  );
}
