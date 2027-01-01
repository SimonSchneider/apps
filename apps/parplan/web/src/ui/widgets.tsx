import type { ComponentChildren } from "preact";
import { useEffect, useId, useState } from "preact/hooks";
import { swedishDate } from "../plan/calc.ts";
import { useApp, useStore } from "./context.tsx";
import { AccountLink } from "platform/ui/account.tsx";
import { Banner, type BannerTexts } from "platform/ui/banner.tsx";
import { Dialog } from "platform/ui/dialog.tsx";
import { BackLink, Link } from "platform/ui/router.tsx";

export function Screen(props: {
  title: string;
  back?: string;
  action?: ComponentChildren;
  /** A form with a button that saves it. It has no way to the account, which would be tapped by mistake. */
  saves?: boolean;
  children: ComponentChildren;
  /** Takes the whole width instead of a column. */
  wide?: boolean;
  /** Where the title leads, for a screen whose title is the name of something that can be renamed: a pencil after it says so, and `label` says it aloud. */
  about?: { href: string; label: string };
}) {
  useEffect(() => {
    document.title = props.title === "Parplan" ? props.title : `${props.title} · Parplan`;
  }, [props.title]);
  return (
    <>
      <header class="top">
        {props.back && (
          <BackLink href={props.back} class="icon-button back" aria-label="Tillbaka">
            <Icon name="back" />
          </BackLink>
        )}
        <h1>
          {props.about ? (
            <Link href={props.about.href} aria-label={props.about.label}>
              {props.title}
              <Icon name="edit" />
            </Link>
          ) : (
            props.title
          )}
        </h1>
        {props.action}
        {!props.saves && <AccountLink class="icon-button" />}
      </header>
      <SyncBanner />
      <main class={props.wide ? "planner" : undefined}>{props.children}</main>
    </>
  );
}

/** For people who aren't signed in. */
export function Welcome(props: { text?: ComponentChildren; children: ComponentChildren }) {
  const text = props.text ?? "Logga in för att synka planen mellan enheter och planera tillsammans.";
  return (
    <main class="welcome">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Parplan</h1>
      {typeof text === "string" ? <p>{text}</p> : text}
      {props.children}
      <a class="hint" href="/">
        Fortsätt utan konto
      </a>
    </main>
  );
}

function SyncBanner() {
  return <Banner class="banner" store={useStore()} status={useApp().status} texts={banner} />;
}

const banner: BannerTexts = {
  unsaved: "Ändringar är inte sparade. Ha appen öppen tills de är det.",
  retry: "Försök igen",
  outdated: "Det finns en ny version av Parplan.",
  update: "Uppdatera",
  signedOut: { text: "Du är utloggad. Ändringar stannar på enheten tills du loggar in.", signIn: "Logga in" },
  offline: (waiting) => (waiting === 0 ? "Offline. Du kan fortsätta ändå." : `Offline. ${count(waiting, "ändring", "ändringar")} synkas när du är uppkopplad igen.`),
};

/** A dialog that slides up from the bottom. Render it only while open. */
export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <Dialog label={props.title} onClose={props.onClose}>
      <div class="sheet-body">
        <div data-head class="sheet-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-button quiet" aria-label="Stäng" onClick={props.onClose}>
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
          Avbryt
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
  link: { button: "Kopiera länk", done: "Länken är kopierad", failed: "Markera länken i stället." },
  token: { button: "Kopiera kod", done: "Koden är kopierad", failed: "Markera koden i stället." },
  address: { button: "Kopiera adress", done: "Adressen är kopierad", failed: "Markera adressen i stället." },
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
            () => toast({ text: `Det gick inte att kopiera. ${texts.failed}` }),
          )
        }
      >
        {texts.button}
      </button>
    </label>
  );
}

/** A field that saves when people leave it, or press Enter. */
export function TextField(props: { label: string; value: string; onSave: (value: string) => void; type?: "text" | "date" | "number"; disabled?: boolean; maxLength?: number; unit?: string; hint?: string }) {
  const [draft, setDraft] = useState<string>();
  const save = () => {
    if (draft !== undefined && draft.trim() !== props.value) props.onSave(draft.trim());
    setDraft(undefined);
  };
  // Someone who may only view reads a date as it's written elsewhere, not as the browser's empty field.
  const written = props.type === "date" && props.disabled;
  return (
    <label class="field">
      <span>{props.label}</span>
      <span class="with-unit">
        <input
          type={(props.type === "date" && !written ? "date" : "text") as "date"}
          {...(props.type === "number" && { inputMode: "numeric" as const })}
          value={written ? (props.value ? swedishDate(props.value) : "–") : (draft ?? props.value)}
          {...(props.maxLength !== undefined && { maxLength: props.maxLength })}
          disabled={props.disabled ?? false}
          enterKeyHint="done"
          autocomplete="off"
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={save}
        />
        {props.unit && <span>{props.unit}</span>}
      </span>
      {props.hint && <small>{props.hint}</small>}
    </label>
  );
}

/** Like TextField, for a whole number within limits. Empty is null. */
export function NumberField(props: { label: string; value: number | null; onSave: (value: number | null) => void; min: number; max: number; disabled?: boolean; unit?: string; hint?: string }) {
  const { value, onSave, min, max, ...rest } = props;
  return <TextField {...rest} type="number" value={value === null ? "" : formatNumber(value)} onSave={(text) => (text === "" ? onSave(null) : (parseNumber(text) !== undefined && onSave(Math.min(max, Math.max(min, parseNumber(text)!)))))} />;
}

export const formatNumber = (n: number): string => Math.round(n).toLocaleString("sv-SE");

/** Reads a whole number the way people write it, such as "42 500 kr". */
export function parseNumber(text: string): number | undefined {
  const n = Number(text.replace(/\s|kr/g, "").replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) ? Math.round(n) : undefined;
}

/** A choice between a few things, side by side. */
export function Segments<T extends string | number>(props: { label: string; value: T; options: { value: T; label: ComponentChildren }[]; onChange: (value: T) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <div class="segments" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} checked={o.value === props.value} disabled={props.disabled} onChange={() => props.onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

const icons = {
  check: "M5 12.500l4.500 4.500L19 7.500",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5.500M12 7.500h.01",
  alert: "M12 4L2.500 20h19zM12 10v4.500M12 17.200h.01",
  calendar: "M4 6h16v14H4zM4 10.5h16M8 3.5V7M16 3.5V7M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01",
  money: "M4 19V11M10 19V5M16 19V8M21 19H3",
  days: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3.500 2",
  family: "M8 10a3 3 0 100-6 3 3 0 000 6zM17 13a2.200 2.200 0 100-4.400 2.200 2.200 0 000 4.400zM2.500 20c0-3.500 2.500-6 5.500-6s5.500 2.500 5.500 6M15 16c2.800-.5 5.500 1 5.500 4",
  trash: "M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13",
  share: "M12 15V4M8 7.500L12 3.500l4 4M5 12v8h14v-8",
  back: "M15 5l-7 7 7 7",
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  people: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M16 4.500a3.5 3.5 0 010 6.500M18 14.500c2 .8 3.5 2.8 3.5 5.5",
  plan: "M4 6h16v14H4zM4 10.500h16M8 3.500V7M16 3.500V7",
  edit: "M5 19l1-4L16 5l3 3L9 18z",
  next: "M9 5l7 7-7 7",
};

export type IconName = keyof typeof icons;

export function Icon(props: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={icons[props.name]} />
    </svg>
  );
}

/** "1 ändring", "2 ändringar". */
export const count = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
