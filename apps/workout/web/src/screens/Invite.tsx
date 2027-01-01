import { useEffect } from "preact/hooks";
import { loginUrl } from "../api.ts";
import { useApp } from "../ui/context.tsx";
import { Screen } from "../ui/account.tsx";

/** An invitation to an account. Whoever has one can't use it. */
export function Invite() {
  const { user } = useApp();
  useEffect(() => {
    if (!user) location.replace(loginUrl());
  }, []);
  if (!user) return null;
  return (
    <Screen title="Invitation" back="/">
      <p class="empty">This link is for someone who has no account yet. You’re signed in as {user.name}, so there’s nothing to do. Send it to who it’s for.</p>
    </Screen>
  );
}
