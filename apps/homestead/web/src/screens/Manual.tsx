import { useEffect, useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { useUploadUrl } from "platform/ui/photo.tsx";
import { goUp, useSearch } from "platform/ui/router.tsx";
import { isManual } from "../manuals.ts";
import { openPdf, type Pdf } from "../pdf.ts";
import { keepWords } from "../read-manual.ts";
import { maxLength } from "../schema.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { aboveNote, useAbout } from "../ui/parts.tsx";
import { Icon, Screen, Sheet } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** Pages are drawn with this many pixels for each that a screen has at most, so that they stay sharp when zoomed in a little. */
const SHARPEST = 3;
/** And never larger than this, as phones give up on larger canvases. */
const MOST_PIXELS = 8_000_000;

/** A manual: its pages, one under the other. */
export function Manual({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { uploads } = useApp();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<{ pdf: Pdf; shape: number } | "opening" | "missing" | "failed">("opening");
  /** Counts up when a file arrives, to try again to open one that wasn't on the device. */
  const [arrived, setArrived] = useState(0);
  const file = store.get("file", id);
  const found = file?.scope === property && isManual(file) ? file : undefined;
  const about = useAbout(property, found?.about ?? null);
  const upload = found?.upload;
  // Search opens a manual at the page that it found: ?page=12.
  const from = Number(new URLSearchParams(useSearch()).get("page")) || 1;
  const waits = open === "missing";
  useEffect(() => (waits ? uploads.subscribe(() => setArrived((n) => n + 1)) : undefined), [waits, uploads]);
  useEffect(() => {
    if (!upload) return;
    let here = true;
    let pdf: Pdf | undefined;
    void (async () => {
      const data = await uploads.read(upload);
      if (!here) return;
      if (!data) return setOpen("missing");
      try {
        pdf = await openPdf(await data.arrayBuffer());
        const shape = await pdf.shape(1);
        if (!here) return pdf.close();
        setOpen({ pdf, shape });
        // One from before manuals had their text for search gets it now.
        const manual = store.get("file", id);
        if (manual) void keepWords(store, uploads, manual, pdf);
      } catch {
        if (here) setOpen("failed");
      }
    })();
    return () => {
      here = false;
      pdf?.close();
    };
  }, [upload, uploads, arrived]);
  if (!found) return <Missing thing back={`/p/${property}`} />;
  const t = words.manuals;
  const back = aboveNote(property, about);
  return (
    <Screen
      title={found.name || t.untitled}
      back={back}
      action={
        <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setEditing(true)}>
          <Icon name="edit" />
        </button>
      }
    >
      {open === "opening" && <p class="lead">{t.opening}</p>}
      {open === "missing" && <p class="lead">{t.notHere}</p>}
      {open === "failed" && (
        <>
          <p class="lead">{t.failed}</p>
          <Copy manual={found} />
        </>
      )}
      {typeof open === "object" && <Pages key={upload} pdf={open.pdf} shape={open.shape} from={from} />}
      {editing && <ManualSheet manual={found} back={back} onClose={() => setEditing(false)} />}
    </Screen>
  );
}

/** Every page in its place from the start, so that the screen is as long as the manual. Only those near the screen are drawn. */
function Pages({ pdf, shape, from }: { pdf: Pdf; shape: number; from: number }) {
  const list = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState(Math.min(from, pdf.pages));
  useEffect(() => {
    // Every page has its place already, so the one to start at can be gone to.
    if (from > 1) list.current!.children[Math.min(from, pdf.pages) - 1]?.scrollIntoView();
  }, []);
  useEffect(() => {
    let asked = 0;
    const find = () => {
      asked = 0;
      // The page that's in the middle of the screen.
      const pages = list.current!.children;
      let [low, high] = [0, pages.length - 1];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (pages[middle]!.getBoundingClientRect().bottom < innerHeight / 2) low = middle + 1;
        else high = middle;
      }
      setAt(low + 1);
    };
    const onScroll = () => (asked ||= requestAnimationFrame(find));
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(asked);
    };
  }, []);
  return (
    <>
      <ol class="pages" ref={list}>
        {Array.from({ length: pdf.pages }, (_, i) => (
          <Page key={i} pdf={pdf} n={i + 1} shape={shape} />
        ))}
      </ol>
      {/* Not a status, which would be read out at every page while scrolling. */}
      <p class="page-number">{words.manuals.page(at, pdf.pages)}</p>
    </>
  );
}

/** One page. It's as tall as the first one until it's been drawn, as most pages of a manual are alike. */
function Page({ pdf, n, shape }: { pdf: Pdf; n: number; shape: number }) {
  const item = useRef<HTMLLIElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [own, setOwn] = useState<number>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // A screen above and a screen below are ready before they're scrolled to.
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)!.isIntersecting), { rootMargin: "100% 0px" });
    observer.observe(item.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let here = true;
    const shown = item.current!.clientWidth;
    const width = Math.min(shown * Math.min(devicePixelRatio * 1.5, SHARPEST), Math.sqrt(MOST_PIXELS / (own ?? shape)));
    const drawing = pdf.draw(n, canvas.current!, width);
    drawing.done.then(
      () => void pdf.shape(n).then((shape) => here && setOwn(shape)),
      () => here && setFailed(true),
    );
    return () => {
      here = false;
      drawing.stop();
    };
  }, [near, pdf, n]);
  return (
    <li ref={item} aria-label={words.manuals.pageNumber(n)} style={{ aspectRatio: `1 / ${own ?? shape}` }}>
      {/* A page that's far away gives its memory back. */}
      {near && !failed && <canvas ref={canvas} />}
      {failed && <p class="lead">{words.manuals.pageFailed}</p>}
    </li>
  );
}

/** The file itself: for printing it, sending it on, or a PDF that this can't show. */
function Copy({ manual, below }: { manual: Row<"file">; below?: boolean }) {
  const url = useUploadUrl(useApp().uploads, manual.upload);
  if (!url) return null;
  return (
    <a class={`button wide${below ? " below" : ""}`} href={url} download={`${manual.name || words.manuals.untitled}.pdf`}>
      {words.manuals.copy}
    </a>
  );
}

/** What a manual is called, a copy of it to open elsewhere, and a way to delete it. */
function ManualSheet({ manual, back, onClose }: { manual: Row<"file">; back: string; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const [name, setName] = useState(manual.name);
  const t = words.manuals;
  const canEdit = store.can("editor", manual.scope);
  const save = () => {
    if (name.trim() !== manual.name) store.update(manual, { name: name.trim() });
    onClose();
  };
  const remove = () => {
    store.remove(manual);
    toast({ text: words.gone(manual.name || t.untitled), action: { label: words.undo, run: () => store.restore(manual) } });
    goUp(back);
  };
  return (
    <Sheet title={t.editing} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {canEdit && (
          <label class="field">
            <span>{words.name}</span>
            <input value={name} maxLength={maxLength.file.name} autocomplete="off" enterKeyHint="done" onInput={(e) => setName(e.currentTarget.value)} />
          </label>
        )}
        {canEdit && (
          <button type="submit" class="primary wide">
            {words.save}
          </button>
        )}
        <Copy manual={manual} below />
        {canEdit && (
          <button type="button" class="danger wide below" onClick={remove}>
            <Icon name="trash" /> {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}
