import { render } from "preact";
import { match, restoreScroll } from "platform/ui/router.tsx";
import { toasting } from "platform/ui/toast.tsx";
import { followUpdates } from "platform/updates.ts";
import { api, safeReturn } from "./api.ts";
import { App, openSession } from "./app.tsx";
import { AddByLink, SignIn } from "./screens/SignIn.tsx";
import { saveUser, savedUser } from "./session.ts";
import { replaceHome } from "./start.ts";
import { userBefore } from "./sync/before.ts";

const root = document.getElementById("app")!;

async function start(): Promise<void> {
  // The app before this one had addresses like /#/exercises.
  if (location.hash.startsWith("#/")) history.replaceState(null, "", location.hash.slice(1));
  // These come before anyone's data is opened, as they may be for someone else.
  if (location.pathname === "/signin") return render(<SignIn returnTo={safeReturn(new URLSearchParams(location.search).get("return"), location.origin)} />, root);
  const link = match("/passkey/:token", location.pathname);
  if (link) return render(<AddByLink token={link["token"]!} />, root);

  let user = savedUser();
  if (!user && (user = userBefore())) saveUser(user);
  // Start right away, and find out meanwhile whether someone has just signed in or changed their name.
  api.me().then(
    (me) => {
      if (user && me.id !== user.id) return; // syncing finds that out too, and starts over
      saveUser(me);
      if (!user) location.reload();
    },
    () => {},
  );
  const session = await openSession(user);
  session.training.closeStale();
  replaceHome(root, () => render(<App session={session} />, root));
  if (location.pathname !== "/") restoreScroll();
  followUpdates(async () => {
    // Nothing may come between the sets of a workout.
    if (session.training.active() || session.busy || toasting()) return false;
    return session.store.saved().then(
      () => true,
      () => false,
    );
  });
}

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js");
}

start().catch((err) => {
  console.error(err);
  root.inert = false;
  root.textContent = "Workout couldn’t open its data on this device. Check that the browser isn’t in private mode, and reload the page.";
});
