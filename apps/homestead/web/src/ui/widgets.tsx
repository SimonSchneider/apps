import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useApp, useStore } from "./context.tsx";
import { englishBanner } from "platform/english.tsx";
import { swedishBanner } from "platform/swedish.tsx";
import { AccountLink } from "platform/ui/account.tsx";
import { Banner } from "platform/ui/banner.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { BackLink } from "platform/ui/router.tsx";
import { words } from "../words.ts";

const WIDE = "(min-width: 64rem)";

/** Whether the window has room for two things next to each other. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const query = matchMedia(WIDE);
    const update = () => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

export function Screen(props: {
  title: string;
  back?: string;
  action?: ComponentChildren;
  /** What's next to the screen in a wide window, such as the map. Elsewhere it doesn't show. */
  beside?: ComponentChildren;
  children: ComponentChildren;
}) {
  const wide = useWide();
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
      {wide && props.beside ? (
        <main class="two">
          <div class="beside">{props.beside}</div>
          <div class="rest">{props.children}</div>
        </main>
      ) : (
        <main>{props.children}</main>
      )}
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
  guide: "M9 6h11M9 12h11M9 18h11M3.500 6l1 1 2-2M3.500 12l1 1 2-2M3.500 18l1 1 2-2",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.600-6 8-6s8 2 8 6",
  phone: "M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z",
  check: "M5 12.500l4.500 4.500L19 7.500",
  camera: "M4 8h3.500l1.500-3h6l1.500 3H20v11H4zM12 16.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7z",
  manual: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  search: "M10.500 17a6.500 6.500 0 100-13 6.500 6.500 0 000 13zM15.500 15.500L20 20",
  upkeep: "M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zM3 10h18M8 3v4M16 3v4M9 15l2 2 4-4",
  list: "M9 6h11M9 12h11M9 18h11M4.500 6h.010M4.500 12h.010M4.500 18h.010",
  link: "M10 14a4 4 0 005.660 0l3-3a4 4 0 00-5.660-5.660l-1 1M14 10a4 4 0 00-5.660 0l-3 3a4 4 0 005.660 5.660l1-1",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  map: "M3 6.500l6-2.500 6 2.500 6-2.500v13.500l-6 2.500-6-2.500-6 2.500zM9 4v13.500M15 6.500V20",
  plan: "M4 4h16v16H4zM4 12h7M11 4v10M11 18v2M14 12h6",
  turn: "M4 12a8 8 0 0113.700-5.700L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 01-13.700 5.700L4 15.500M4 20v-4.500h4.500",
};

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[props.name]} />
    </svg>
  );
}

