import type { Row } from "platform/sync/store.ts";
import { useApp } from "../../ui/context.tsx";
import { Card, RowLink, Screen } from "../../ui/widgets.tsx";

/** Where the economy can be had as a file. There is one way, which every app here has: a program fetches it with a token. */
export function Export(_: { economy: Row<"economy"> }) {
  const { user, status } = useApp();
  const signedIn = user !== undefined && status !== "local";
  return (
    <Screen title="Export" back="/more">
      <p class="lead">
        Everything you can see in Pefi can be downloaded as one JSON file by a program, such as a backup that runs every night. It needs a backup token, which you make under your account. The file isn’t encrypted, so keep it and the token to yourself.
      </p>
      <Card>
        <ul class="rows">
          <RowLink href="/account" name="Backup tokens" text={signedIn ? "Under your account" : "Sign in first: a token belongs to an account"} />
        </ul>
      </Card>
      <p class="hint">To save a file yourself, here and now, use “Export in pefigo’s format” under More. It is another file: pefigo’s tables, which the import under More reads.</p>
    </Screen>
  );
}
