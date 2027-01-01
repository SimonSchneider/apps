import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { useApp, useStore } from "./context.tsx";
import { count } from "platform/english.tsx";
import { AccountLink } from "platform/ui/account.tsx";
import { Banner, type BannerTexts } from "platform/ui/banner.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { goBack, Link, navigate } from "platform/ui/router.tsx";

export function Screen(props: {
  title: string;
  back?: string;
  /** Back leads to where the user came from instead, if that's in the app. */
  returns?: boolean;
  action?: ComponentChildren;
  /** A form with a button that saves it. It has no way to the account, which would be tapped by mistake. */
  saves?: boolean;
  children: ComponentChildren;
}) {
  useEffect(() => {
    document.title = props.title === "Chores" ? props.title : `${props.title} · Chores`;
  }, [props.title]);
  return (
    <>
      <header class="top">
        {props.back && (
          <Link href={props.back} class="icon-button back" aria-label="Back" onFollow={props.returns ? (href) => goBack(href) : navigate}>
            <Icon name="back" />
          </Link>
        )}
        <h1>{props.title}</h1>
        {props.action}
        {!props.saves && <AccountLink class="icon-button" />}
      </header>
      <SyncBanner />
      <main>{props.children}</main>
    </>
  );
}

/** For people who aren't signed in. */
export function Welcome(props: { text?: ComponentChildren; children: ComponentChildren }) {
  const text = props.text ?? "Sign in to sync between devices, and to share.";
  return (
    <main class="welcome">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Chores</h1>
      {typeof text === "string" ? <p>{text}</p> : text}
      {props.children}
      <a class="hint" href="/">
        Continue without an account
      </a>
    </main>
  );
}

function SyncBanner() {
  return <Banner class="banner" store={useStore()} status={useApp().status} texts={banner} />;
}

const banner: BannerTexts = {
  unsaved: "Changes aren’t saved. Keep this tab open until they are.",
  retry: "Try again",
  outdated: "There’s a new version of Chores.",
  update: "Update",
  signedOut: { text: "You’re signed out. Changes stay on this device until you sign in.", signIn: "Sign in" },
  offline: (waiting) => (waiting === 0 ? "Offline. You can go on anyway." : `Offline. ${count(waiting, "change")} will sync once you’re online.`),
};

/** A dialog that slides up from the bottom. Render it only while open. */
export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <Dialog label={props.title} onClose={props.onClose}>
      <div class="sheet-body">
        <div data-head class="sheet-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-button quiet" aria-label="Close" onClick={props.onClose}>
            <Icon name="close" />
          </button>
        </div>
        {props.children}
      </div>
    </Dialog>
  );
}

export function Confirm(props: { title: string; text: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <p>{props.text}</p>
      <div class="buttons">
        <button type="button" onClick={props.onClose}>
          Cancel
        </button>
        <button type="button" class="danger" onClick={props.onConfirm}>
          {props.action}
        </button>
      </div>
    </Sheet>
  );
}

/** A link to pass on. */
const copied = {
  link: { button: "Copy link", done: "Link copied", failed: "Select the link instead." },
  token: { button: "Copy token", done: "Token copied", failed: "Select the token instead." },
  address: { button: "Copy address", done: "Address copied", failed: "Select the address instead." },
};

export function CopyLink(props: { label: string; text: string; value: string; what?: keyof typeof copied }) {
  const { toast } = useApp();
  const texts = copied[props.what ?? "link"];
  return (
    <label class="field">
      <span>{props.text}</span>
      <input readOnly value={props.value} aria-label={props.label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        onClick={() =>
          navigator.clipboard.writeText(props.value).then(
            () => toast({ text: texts.done }),
            () => toast({ text: `Couldn’t copy. ${texts.failed}` }),
          )
        }
      >
        {texts.button}
      </button>
    </label>
  );
}

/** Each is the d of a path, 24 by 24. */
const icons = {
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  next: "M9 5l7 7-7 7",
  check: "M5 12.500l4.500 4.500L19 7.500",
  snooze: "M4 13h6l-6 7h6M13 4h7l-7 8h7",
  undo: "M8.500 4.500L4 9l4.500 4.500M4 9h10a5.500 5.500 0 010 11H8",
  early: "M12 20V5M5.500 11L12 4.500l6.500 6.500",
  link: "M10 14a4 4 0 006 .5l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-6-.5l-3 3a4 4 0 005.700 5.700l1-1",
  history: "M4 6h16v14H4zM4 10.500h16M8 3.500V7M16 3.500V7",
  people: "M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2.500 20c.3-4 2.800-6 6.500-6s6.200 2 6.500 6M16 4.300a3.500 3.500 0 010 6.400M18 14.500c2 .8 3.300 2.600 3.500 5.500",
};

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[props.name]} />
    </svg>
  );
}

export { count };
