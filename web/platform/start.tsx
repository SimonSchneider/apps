import { render } from "preact";
import { api, safeReturn, type User } from "./api.ts";
import { app } from "./app.ts";
import { savedUser, saveUser, takeSaid, type Session } from "./session.ts";
import { HttpError } from "./sync/syncer.ts";
import { match } from "./ui/router.tsx";
import { AddByLink, SignIn } from "./ui/signin.tsx";
import { showToast, Toasts, toasting } from "./ui/toast.tsx";
import { followUpdates } from "./updates.ts";

export interface StartOptions<S extends Session> {
  /** Nothing works before someone signs in. Otherwise the app begins without an account. */
  needsAccount?: boolean;
  /** Who used the app before there was anyone saved. */
  userBefore?: () => User | undefined;
  open: (user: User | undefined) => Promise<S>;
  /** Puts the app on screen. */
  show: (session: S, root: HTMLElement) => void | Promise<void>;
  /** Whether loading the page again for a new version would disturb something that the shared code can't know. */
  busy?: (session: S) => boolean;
}

/** Starts the app, or the screen for signing in. Calls describe first. */
export function start<S extends Session>(options: StartOptions<S>): void {
  const root = document.getElementById("app")!;
  if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
  open(root, options).catch((err) => {
    console.error(err);
    root.inert = false;
    root.textContent = app.texts.cantOpen;
  });
}

async function open<S extends Session>(root: HTMLElement, options: StartOptions<S>): Promise<void> {
  // These come before anyone's data is opened, as they may be for someone else.
  if (location.pathname === "/signin") return render(<SignIn returnTo={safeReturn(new URLSearchParams(location.search).get("return"), location.origin)} asked />, root);
  const link = match("/passkey/:token", location.pathname);
  if (link) return render(<AddByLink token={link["token"]!} toApp={!!options.needsAccount} />, root);

  const said = takeSaid();
  let user = savedUser();
  if (!user && (user = options.userBefore?.())) saveUser(user);
  if (!user && options.needsAccount) {
    try {
      user = await api.me();
      saveUser(user);
    } catch (err) {
      const offline = !(err instanceof HttpError && err.status === 401);
      if (said) showToast({ text: said });
      return render(
        <>
          <SignIn returnTo={location.pathname + location.search} offline={offline} />
          <Toasts />
        </>,
        root,
      );
    }
  } else {
    // Start right away, and find out meanwhile whether someone has just signed in or changed their name.
    api.me().then(
      (me) => {
        if (user && me.id !== user.id) return; // syncing finds that out too, and starts over
        saveUser(me);
        if (!user) location.reload();
      },
      () => {},
    );
  }
  const session = await options.open(user);
  await options.show(session, root);
  if (said) showToast({ text: said });
  followUpdates(async () => {
    if (toasting() || options.busy?.(session)) return false;
    return session.store.saved().then(
      () => true,
      () => false,
    );
  });
}
