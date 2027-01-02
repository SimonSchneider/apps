import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Item } from "platform/markdown.ts";
import { Markdown } from "platform/ui/markdown.tsx";
import { BackLink, Link } from "platform/ui/router.tsx";
import { api } from "../api.ts";
import { blocksOf, boxesOf, readAddress } from "../guides.ts";
import type { GuestView } from "../guests.ts";
import { Icon, Sheet } from "../ui/widgets.tsx";
import { words } from "../words.ts";

export const guestGuideUrl = (token: string, guide: string): string => `/guest/${token}/guides/${guide}`;

/**
 * What's ticked in a guide. It's the guest's own round, which the hosts don't
 * see, and it lasts as long as the page is open, also when it loads again.
 */
function useTicks(guide: string): [Set<string>, (box: string) => void] {
  const key = `guest-${guide}`;
  const [ticked, setTicked] = useState(() => {
    try {
      return new Set<string>(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
    } catch {
      return new Set<string>();
    }
  });
  const toggle = (box: string) => {
    const next = new Set(ticked);
    if (!next.delete(box)) next.add(box);
    setTicked(next);
    try {
      sessionStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // Then it's only until the page loads again.
    }
  };
  return [ticked, toggle];
}

/** A guide as a guest reads it. */
export function GuestGuide({ token, guide, view }: { token: string; guide: GuestView["guides"][number]; view: GuestView }) {
  const [ticked, toggle] = useTicks(guide.id);
  const [shown, setShown] = useState<{ file: string; alt: string }>();
  const t = words.guides;
  const blocks = blocksOf(guide.text);
  const boxes = boxesOf(blocks);
  const done = boxes.filter((box) => ticked.has(box)).length;
  useEffect(() => {
    document.title = guide.name;
  }, [guide.name]);

  // Other guides for guests are opened. What else the text links to is only its words.
  const link = (href: string, children: ComponentChildren) => {
    const to = readAddress(href);
    return to?.kind === "guide" && view.guides.some((other) => other.id === to.id) ? <Link href={guestGuideUrl(token, to.id)}>{children}</Link> : undefined;
  };
  const image = (src: string, alt: string) => {
    const to = readAddress(src);
    if (to?.kind !== "file" || !guide.photos.includes(to.id)) return undefined;
    return (
      <button type="button" class="figure" aria-label={alt || words.photos.untitled} onClick={() => setShown({ file: to.id, alt })}>
        <div class="photo">
          <img src={api.guestPhoto(token, to.id)} alt="" loading="lazy" />
        </div>
        {alt && <small>{alt}</small>}
      </button>
    );
  };
  const box = (_: Item, n: number) => {
    const key = boxes[n - 1]!;
    const done = ticked.has(key);
    return (
      <button type="button" class="tick" aria-label={t.tick(n)} aria-pressed={done} onClick={() => toggle(key)}>
        {done && <Icon name="check" />}
      </button>
    );
  };
  return (
    <>
      <header class="top">
        <BackLink href={`/guest/${token}`} class="icon-button back" aria-label={words.back}>
          <Icon name="back" />
        </BackLink>
        <h1>{guide.name}</h1>
      </header>
      <main>
        {boxes.length > 0 && (
          <div class="progress">
            <progress value={done} max={boxes.length} aria-label={t.done(done, boxes.length)} />
            <span>{done === boxes.length ? t.allDone : t.done(done, boxes.length)}</span>
          </div>
        )}
        <div class="text">
          <Markdown blocks={blocks} link={link} image={image} box={box} />
        </div>
      </main>
      {shown && (
        <Sheet title={shown.alt || words.photos.untitled} onClose={() => setShown(undefined)}>
          <img class="shown" src={api.guestPhoto(token, shown.file)} alt={shown.alt} tabIndex={-1} autofocus />
        </Sheet>
      )}
    </>
  );
}
