import { app, type FilesInApp } from "../app.ts";
import type { Store } from "../sync/store.ts";
import { addCopies, readSaved, saveAll } from "../transfer.ts";
import { navigate } from "./router.tsx";
import { saveJson } from "./save.ts";
import { showToast } from "./toast.tsx";

/** Keeping everything in a file, and getting it back. It needs no account and no connection. */
export function Files({ store }: { store: Store }) {
  const { copying, texts, all } = app.files as FilesInApp;
  const { classes, Section } = app.look;
  const save = () => {
    const name = `${app.id}-${new Date().toLocaleDateString("sv-SE")}.json`; // YYYY-MM-DD
    saveJson(name, saveAll(store));
    showToast({ text: texts.saved(name) });
  };
  const open = async (file: File) => {
    const saved = readSaved(store, await file.text().catch(() => ""), copying);
    if (!saved) return showToast({ text: texts.notOurs });
    const copies = addCopies(store, saved, copying, texts.copyOf);
    if (copies.length === 0) return showToast({ text: texts.empty });
    navigate(copies.length === 1 && app.joined ? app.joined(copies[0]!.type, copies[0]!.id) : (all ?? "/"));
    showToast({ text: texts.opened(copies.length) });
  };
  return (
    <Section title={texts.title} text={texts.text}>
      <div class="files">
        <button type="button" class={classes.row} onClick={save}>
          {texts.save}
        </button>
        <label class="button">
          {texts.open}
          <input
            type="file"
            accept=".json,application/json"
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
