import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Item } from "platform/markdown.ts";
import { Markdown } from "platform/ui/markdown.tsx";
import { Photo } from "platform/ui/photo.tsx";
import { Link } from "platform/ui/router.tsx";
import { addBox, began, readAddress, readGuide, setTick, startOver, withText, type Guide as GuideRow } from "../guides.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { GuideSheet } from "../ui/forms.tsx";
import { aboveNote, linkedUrl, useAbout } from "../ui/parts.tsx";
import { PhotoSheet } from "../ui/photos.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { EntryRows } from "../ui/upkeep.tsx";
import { GuideEditor } from "../ui/writing.tsx";
import { finish, timesDone } from "../upkeep.ts";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** How something is done: what people wrote, with its boxes, which are ticked off while doing it. */
export function Guide({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { toast, uploads, user } = useApp();
  const [details, setDetails] = useState(false);
  /** The guide as it was when someone began to write. */
  const [writing, setWriting] = useState<GuideRow>();
  const [next, setNext] = useState("");
  const [shown, setShown] = useState<{ file: string; shows: string }>();
  const guide = store.get("guide", id);
  const about = useAbout(property, guide?.about ?? null);
  if (!guide || guide.scope !== property) return <Missing thing back={`/p/${property}`} />;
  const t = words.guides;
  const { text, blocks, boxes } = readGuide(store, guide);
  const done = boxes.filter((box) => box.done).length;
  const canEdit = store.can("editor", property);
  const photo = store.get("file", shown?.file ?? "");

  const finished = boxes.length > 0 && done === boxes.length;
  const times = timesDone(store, guide);
  // The round began with its first tick. Two people who each did a part of it offline have all of it ticked and no line.
  const since = began(store, guide);
  const logged = since !== undefined && times.some((entry) => entry.day >= since);
  const log = () => {
    const undo = finish(store, guide, user?.name ?? "");
    if (undo) toast({ text: t.logged(guide.name), action: { label: words.undo, run: undo } });
  };

  // What the text links to is opened in the app, if it's still there.
  const link = (href: string, children: ComponentChildren) => {
    const to = readAddress(href);
    const url = to && to.kind !== "file" ? linkedUrl(store, property, to.kind, to.id) : undefined;
    return url ? <Link href={url}>{children}</Link> : undefined;
  };
  const image = (src: string, alt: string) => {
    const to = readAddress(src);
    const file = to?.kind === "file" ? store.get("file", to.id) : undefined;
    if (file?.scope !== property || !file.format.startsWith("image/")) return undefined;
    return (
      <button type="button" class="figure" aria-label={alt || words.photos.untitled} onClick={() => setShown({ file: file.id, shows: alt })}>
        <Photo uploads={uploads} id={file.upload} class="photo" />
        {alt && <small>{alt}</small>}
      </button>
    );
  };
  const tick = (key: string, on: boolean) => {
    setTick(store, guide, key, on);
    // The last one says that the whole guide was done.
    if (on && !logged && boxes.every((box) => box.done || box.key === key)) log();
  };
  // Ticking is an edit like any other, so those who can only view see the round, and can't tick.
  const box = (_: Item, n: number) => {
    const { key, done } = boxes[n - 1]!;
    return (
      <button type="button" class="tick" aria-label={t.tick(n)} aria-pressed={done} disabled={!canEdit} onClick={() => tick(key, !done)}>
        {done && <Icon name="check" />}
      </button>
    );
  };
  return (
    <Screen
      title={guide.name}
      back={aboveNote(property, about)}
      action={
        canEdit && (
          <button type="button" class="icon-button" aria-label={t.editing} onClick={() => setDetails(true)}>
            <Icon name="edit" />
          </button>
        )
      }
    >
      {(about || guide.occasion.trim()) && (
        <p class="way">
          {about && <Link href={about.href}>{about.name}</Link>}
          {about && guide.occasion.trim() && " · "}
          {guide.occasion.trim()}
        </p>
      )}
      {writing ? (
        <GuideEditor from={writing} onClose={() => setWriting(undefined)} />
      ) : (
        <>
          {!text.trim() && <p class="lead">{canEdit ? t.noSteps : t.empty}</p>}
          {boxes.length > 0 && (
            <div class="progress">
              <progress value={done} max={boxes.length} aria-label={t.done(done, boxes.length)} />
              <span>{finished ? t.allDone : t.done(done, boxes.length)}</span>
              {/* Also when nothing is ticked, so that nothing moves with the first tick. */}
              <button
                type="button"
                class="quiet"
                disabled={done === 0 || !canEdit}
                onClick={() => {
                  const undo = startOver(store, guide);
                  toast({ text: t.startedOver, action: { label: words.undo, run: undo } });
                }}
              >
                {t.startOver}
              </button>
            </div>
          )}
          {finished && !logged && canEdit && (
            <button type="button" class="wide below" onClick={log}>
              <Icon name="check" /> {t.log}
            </button>
          )}
          {blocks.length > 0 && (
            <div class="text">
              <Markdown blocks={blocks} link={link} image={image} box={box} />
            </div>
          )}
          {canEdit && (
            <form
              class="add"
              onSubmit={(e) => {
                e.preventDefault();
                if (!next.trim()) return;
                if (addBox(store, guide, next)) setNext("");
                else toast({ text: t.writing.noRoom });
              }}
            >
              <input aria-label={t.nextStep} placeholder={boxes.length === 0 ? t.stepHint : t.nextStep} value={next} maxLength={500} autocomplete="off" enterKeyHint="done" onInput={(e) => setNext(e.currentTarget.value)} />
              <button type="submit" disabled={!next.trim()}>
                {words.add}
              </button>
            </form>
          )}
          {canEdit && (
            <button type="button" class="wide" onClick={() => setWriting(withText(store, guide))}>
              <Icon name="edit" /> {t.write}
            </button>
          )}
        </>
      )}
      {!writing && times.length > 0 && (
        <section>
          <h2>{words.upkeep.history}</h2>
          <EntryRows entries={times} year />
        </section>
      )}
      {details && <GuideSheet scope={property} about={guide.about} guide={guide} onClose={() => setDetails(false)} />}
      {photo && shown && <PhotoSheet photo={photo} shows={shown.shows} onClose={() => setShown(undefined)} />}
    </Screen>
  );
}
