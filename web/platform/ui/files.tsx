import { app, type FilesInApp } from "../app.ts";
import type { Store } from "../sync/store.ts";
import { addCopies, packFile, readSaved, saveAll, unpackFile, uploadsOf } from "../transfer.ts";
import type { Uploads } from "../uploads/uploads.ts";
import { navigate } from "./router.tsx";
import { saveFile, saveJson } from "./save.ts";
import { showToast } from "./toast.tsx";

/**
 * Keeping everything in a file, and getting it back. It needs no account and
 * no connection. uploads are the photos and other files of an app that has
 * them, which go into the file too.
 */
export function Files({ store, uploads }: { store: Store; uploads?: Pick<Uploads, "read" | "restore" | "sync"> | undefined }) {
  const { copying, texts, all } = app.files as FilesInApp;
  const { classes, Section } = app.look;
  const kept = copying.uploads && uploads;
  const save = async () => {
    const day = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD
    if (!kept) {
      saveJson(`${app.id}-${day}.json`, saveAll(store));
      return showToast({ text: texts.saved(`${app.id}-${day}.json`) });
    }
    const name = `${app.id}-${day}.${app.id}`;
    const { file, missing } = await packFile(saveAll(store), copying.uploads, kept);
    saveFile(name, file);
    showToast({ text: [texts.saved(name), missing > 0 && texts.withoutUploads?.(missing)].filter((part) => !!part).join(" ") });
  };
  const open = async (file: File) => {
    const unpacked = await unpackFile(app.id, file).catch(() => undefined);
    const saved = unpacked && readSaved(store, unpacked.text, copying);
    if (!saved) return showToast({ text: texts.notOurs });
    if (kept) {
      // The photos first: if there's no room for them, nothing else happens either.
      const used = new Set(uploadsOf(saved, copying.uploads));
      try {
        await kept.restore(unpacked.uploads.filter((upload) => used.has(upload.id)));
      } catch {
        return showToast({ text: texts.noRoom ?? texts.notOurs });
      }
    }
    const copies = addCopies(store, saved, copying, texts.copyOf);
    if (kept) void kept.sync();
    if (copies.length === 0) return showToast({ text: texts.empty });
    navigate(copies.length === 1 && app.joined ? app.joined(copies[0]!.type, copies[0]!.id) : (all ?? "/"));
    showToast({ text: texts.opened(copies.length) });
  };
  return (
    <Section title={texts.title} text={texts.text}>
      <div class="files">
        <button type="button" class={classes.row} onClick={() => void save()}>
          {texts.save}
        </button>
        <label class="button">
          {texts.open}
          <input
            type="file"
            // A file with photos has an ending of the app's own, which phones don't know to offer. So there, any file can be chosen.
            {...(!kept && { accept: ".json,application/json" })}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void open(file);
              e.currentTarget.value = ""; // so that the same one can be chosen again
            }}
          />
        </label>
      </div>
    </Section>
  );
}
