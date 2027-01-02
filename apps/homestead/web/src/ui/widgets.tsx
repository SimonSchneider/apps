import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { useApp, useStore } from "./context.tsx";
import { englishBanner } from "platform/english.tsx";
import { swedishBanner } from "platform/swedish.tsx";
import { AccountLink } from "platform/ui/account.tsx";
import { Banner } from "platform/ui/banner.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { BackLink } from "platform/ui/router.tsx";
import { words } from "../words.ts";

export function Screen(props: {
  title: string;
  back?: string;
  action?: ComponentChildren;
  children: ComponentChildren;
}) {
  useEffect(() => {
    document.title = props.title === "Homestead" ? props.title : `${props.title} · Homestead`;
  }, [props.title]);
  return (
    <>
      <header class="top">
        {props.back && (
          <BackLink href={props.back} class="icon-button back" aria-label={words.back}>
            <Icon name="back" />
          </BackLink>
        )}
        <h1>{props.title}</h1>
        {props.action}
        <AccountLink class="icon-button" />
      </header>
      <SyncBanner />
      <main>{props.children}</main>
    </>
  );
}

/** For people who aren't signed in. */
export function Welcome(props: { text?: ComponentChildren; children: ComponentChildren }) {
  const text = props.text ?? words.welcome.text;
  return (
    <main class="welcome">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Homestead</h1>
      {typeof text === "string" ? <p>{text}</p> : text}
      {props.children}
      <a class="hint" href="/">
        {words.welcome.without}
      </a>
    </main>
  );
}

function SyncBanner() {
  const banner = words.locale === "sv-SE" ? swedishBanner("Homestead") : englishBanner("Homestead");
  return <Banner class="banner" store={useStore()} status={useApp().status} texts={banner} />;
}

/** A dialog that slides up from the bottom. Render it only while open. */
export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <Dialog label={props.title} onClose={props.onClose}>
      <div class="sheet-body">
        <div data-head class="sheet-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-button quiet" aria-label={words.close} onClick={props.onClose}>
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
          {words.cancel}
        </button>
        <button type="button" class="danger" onClick={props.onConfirm}>
          {props.action}
        </button>
      </div>
    </Sheet>
  );
}

/** Something to copy and pass on. */
export function CopyLink(props: { label: string; text: string; value: string; what?: "link" | "token" | "address" }) {
  const { toast } = useApp();
  const texts = words.copy[props.what ?? "link"];
  return (
    <label class="field">
      <span>{props.text}</span>
      <input readOnly value={props.value} aria-label={props.label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        onClick={() =>
          navigator.clipboard.writeText(props.value).then(
            () => toast({ text: texts.done }),
            () => toast({ text: texts.failed }),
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
  share: "M12 15V4M8 7.500L12 3.500l4 4M5 12v8h14v-8",
  trash: "M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4",
  building: "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6",
  room: "M5 21V4h10v17M3 21h18M15 6l4 1.500V21M11.500 12.500v1",
  outdoors: "M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5",
  place: "M12 21s-7-6.200-7-11a7 7 0 0114 0c0 4.800-7 11-7 11zM12 12.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z",
  thing: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
};

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[props.name]} />
    </svg>
  );
}

