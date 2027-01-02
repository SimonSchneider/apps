// Photos of a place or a thing: the rating plate, where the valve is.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Photo, useUploadUrl } from "platform/ui/photo.tsx";
import { NotAPhoto, shrinkPhoto } from "platform/uploads/photo.ts";
import { inOrder } from "../places.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { Icon, Sheet } from "./widgets.tsx";

/** Large enough to read a rating plate, and small enough to keep hundreds on a phone. */
const MAX_SIDE = 2560;

type File = Row<"file">;

/** The photos of what this is about, for a place or a thing that's deleted or brought back with them. */
export const photosOf = (files: readonly File[], about: ReadonlySet<string>): File[] => files.filter((file) => about.has(file.about ?? ""));

/** The photos of a place or a thing, and a way to add some. */
export function Photos({ about, scope }: { about: string; scope: string }) {
  const store = useStore();
  const { uploads, toast } = useApp();
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const t = words.photos;
  const photos = inOrder(store.all("file", scope).filter((file) => file.about === about && file.format.startsWith("image/")));
  const canEdit = store.can("editor", scope);
  if (photos.length === 0 && !canEdit) return null;
  const add = async (chosen: Blob[]) => {
    setBusy(true);
    try {
      for (const [i, photo] of chosen.entries()) {
        const small = await shrinkPhoto(photo, MAX_SIDE, 0.85);
        const upload = await uploads.add(small);
        // In the order in which they were chosen.
        store.create("file", scope, { about, upload, format: small.type, createdAt: Date.now() + i });
      }
    } catch (err) {
      toast({ text: err instanceof NotAPhoto ? t.notPhoto : t.noRoom });
    } finally {
      setBusy(false);
    }
  };
  const shown = photos.find((photo) => photo.id === open);
  return (
    <section>
      <h2>{t.title}</h2>
      {photos.length === 0 && <p class="lead">{t.text}</p>}
      <ul class="photos">
        {photos.map((photo, i) => (
          <li key={photo.id}>
            <button type="button" aria-label={photo.name || t.numbered(i + 1)} onClick={() => setOpen(photo.id)}>
              <Photo uploads={uploads} id={photo.upload} class="photo" />
            </button>
          </li>
        ))}
      </ul>
      {canEdit && (
        <label class="button wide picker" aria-disabled={busy}>
          <Icon name="camera" /> {t.add}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={busy}
            onChange={(e) => {
              const chosen = [...(e.currentTarget.files ?? [])];
              e.currentTarget.value = ""; // so that the same one can be chosen again
              if (chosen.length > 0) void add(chosen);
            }}
          />
        </label>
      )}
      {shown && <PhotoSheet photo={shown} onClose={() => setOpen(undefined)} />}
    </section>
  );
}

/** One photo, large, with what it shows. */
function PhotoSheet({ photo, onClose }: { photo: File; onClose: () => void }) {
  const store = useStore();
  const { uploads, toast } = useApp();
  const [name, setName] = useState(photo.name);
  const url = useUploadUrl(uploads, photo.upload);
  const t = words.photos;
  const canEdit = store.can("editor", photo.scope);
  const save = () => {
    if (name.trim() !== photo.name) store.update(photo, { name: name.trim() });
  };
  const remove = () => {
    store.remove(photo);
    toast({ text: t.gone, action: { label: words.undo, run: () => store.restore(photo) } });
    onClose();
  };
  return (
    <Sheet
      title={photo.name || t.untitled}
      onClose={() => {
        save();
        onClose();
      }}
    >
      {/* The keyboard starts here and not in the field below, which would cover the photo with a phone's keys. */}
      {url ? <img class="shown" src={url} alt={photo.name} tabIndex={-1} autofocus /> : <p class="lead" tabIndex={-1} autofocus>{t.notHere}</p>}
      {canEdit && (
        <label class="field">
          <span>{t.caption}</span>
          <input value={name} placeholder={t.captionHint} maxLength={maxLength.file.name} autocomplete="off" enterKeyHint="done" onInput={(e) => setName(e.currentTarget.value)} onBlur={save} />
        </label>
      )}
      {canEdit && (
        <button type="button" class="danger wide below" onClick={remove}>
          <Icon name="trash" /> {t.delete}
        </button>
      )}
    </Sheet>
  );
}
