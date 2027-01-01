import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { useApp, useStore } from "./context.tsx";
import { count } from "platform/english.tsx";
import { AccountLink } from "platform/ui/account.tsx";
import { Banner, type BannerTexts } from "platform/ui/banner.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { goBack, Link, usePath } from "platform/ui/router.tsx";

/**
 * What every screen is in: its title, the notice about syncing, and the five
 * places to go to once an economy is open. roomy is for a screen that has more
 * to show in a wide window than one column of text. Back returns to the
 * screen it was opened from, and leads to `back` when the app was opened here.
 */
export function Screen(props: { title: string; back?: string; action?: ComponentChildren; roomy?: boolean; children: ComponentChildren }) {
  const { economy } = useApp();
  useEffect(() => {
    document.title = props.title === "Pefi" ? props.title : `${props.title} · Pefi`;
  }, [props.title]);
  return (
    <div class={`page${economy ? " with-places" : ""}${props.roomy ? " roomy" : ""}`}>
      {economy && <Places />}
      <header class="top">
        {props.back && (
          <Link href={props.back} class="icon-button back" aria-label="Back" onFollow={(href) => goBack(href)}>
            <Icon name="back" />
          </Link>
        )}
        <h1>{props.title}</h1>
        {props.action}
        <AccountLink class="icon-button" />
      </header>
      <SyncBanner />
      <main>{props.children}</main>
    </div>
  );
}

/** The five places of the app, each with its address. What is under More counts as More. */
const places = [
  { href: "/", name: "Overview", icon: "overview" },
  { href: "/balances", name: "Balances", icon: "balances" },
  { href: "/money", name: "Money", icon: "money" },
  { href: "/future", name: "Future", icon: "future" },
  { href: "/more", name: "More", icon: "more" },
] as const;

/** A bar at the bottom of a phone, and a rail at the side of a wide window. The style sheet decides which. */
function Places() {
  const path = usePath();
  const here = places.find((p) => p.href !== "/" && (path === p.href || path.startsWith(`${p.href}/`))) ?? (path === "/" ? places[0] : places[4]);
  return (
    <nav class="places" aria-label="Main">
      {places.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p === here ? "page" : undefined}>
          <Icon name={p.icon} />
          {p.name}
        </Link>
      ))}
    </nav>
  );
}

/** For people who aren't signed in. */
export function Welcome(props: { text?: ComponentChildren; children: ComponentChildren }) {
  const text = props.text ?? "Sign in to sync between devices, and to share.";
  return (
    <main class="welcome">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Pefi</h1>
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
  outdated: "There’s a new version of Pefi.",
  update: "Update",
  signedOut: { text: "You’re signed out. Changes stay on this device until you sign in.", signIn: "Sign in" },
  offline: (waiting) => (waiting === 0 ? "Offline. You can go on anyway." : `Offline. ${count(waiting, "change")} will sync once you’re online.`),
};

/** A group of things on a screen, under a heading if it has one. */
export function Card(props: { title?: string; children: ComponentChildren }) {
  return (
    <section class="card">
      {props.title && <h2>{props.title}</h2>}
      {props.children}
    </section>
  );
}

/** A row that leads somewhere, with a line of explanation. */
export function RowLink(props: { href: string; name: string; text?: string | undefined }) {
  return (
    <li>
      <Link href={props.href} class="row-link">
        <span>
          {props.name}
          {props.text && <small>{props.text}</small>}
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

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
  warning: "M12 4l9 16H3zM12 10v4.500M12 17.500v.010",
  overview: "M4 13a8 8 0 0116 0M12 13l3.500-4M4 18h16",
  balances: "M4 7.500h16v11H4zM4 11h16M15.500 15h1.500",
  money: "M4 8.500h13.500M14 5l3.500 3.500L14 12M20 15.500H6.500M10 12l-3.500 3.500L10 19",
  future: "M4 18l5-6 4 3 7-9M15.500 6H20v4.500",
  more: "M4.750 12a.750.750 0 101.500 0a.750.750 0 10-1.500 0M11.250 12a.750.750 0 101.500 0a.750.750 0 10-1.500 0M17.750 12a.750.750 0 101.500 0a.750.750 0 10-1.500 0",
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
