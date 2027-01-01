import { savedAs } from "platform/english.tsx";
import type { Row } from "platform/sync/store.ts";
import { navigate } from "platform/ui/router.tsx";
import { saveJson } from "platform/ui/save.ts";
import { dateOf, today } from "../../calc/day.ts";
import { currentBook } from "../../model/book.ts";
import { fileName, openSaved, readSaved, savedFile } from "../../model/file.ts";
import { useApp, useStore } from "../../ui/context.tsx";

/**
 * The row under More that saves the economy as a file. It is made from what
 * this device has, so it works offline, and for someone who may only look.
 */
export function SaveFileRow({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const { toast } = useApp();
  const run = () => {
    const book = currentBook(store, economy.id);
    if (!book) return;
    const name = fileName(economy.name, dateOf(today()));
    saveJson(name, savedFile(book));
    toast({ text: `${savedAs(name)}.` });
  };
  return (
    <li>
      <button type="button" class="row-link" onClick={run}>
        <span>
          Save as a file
          <small>A copy of everything in it, which opens as a new economy</small>
        </span>
      </button>
    </li>
  );
}

/**
 * The button that opens a saved file: what is in it becomes a new economy,
 * which is then the one that is open. Nothing that is here already changes.
 */
export function OpenFile(props: { class?: string }) {
  const store = useStore();
  const { toast, open } = useApp();
  const read = async (file: File) => {
    const saved = readSaved(await file.text().catch(() => ""));
    if (!saved) return toast({ text: "That isn’t a file that Pefi saved." });
    const made = openSaved(store, saved);
    // Only when all of it is on the device is it said to be here, and shown:
    // said at once, the app could be closed while the rows were still being
    // written, and the economy was then there without them.
    const kept = await store.saved().then(
      () => true,
      () => false,
    );
    open(made[0]!);
    navigate("/");
    // The app says by itself that it couldn't save.
    if (!kept) return;
    const name = store.get("economy", made[0]!)?.name ?? "";
    toast({ text: made.length === 1 ? `${name} is here, as a new economy.` : `The ${made.length} economies of the file are here, as new ones. ${name} is open.` });
  };
  return (
    <label class={`button file ${props.class ?? ""}`.trimEnd()}>
      Open a saved file
      <input
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = ""; // so that choosing the same file again counts
          if (file) void read(file);
        }}
      />
    </label>
  );
}
