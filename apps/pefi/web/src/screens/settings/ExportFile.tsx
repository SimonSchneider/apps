import type { Row } from "platform/sync/store.ts";
import { saveJson } from "platform/ui/save.ts";
import { dateOf, today } from "../../calc/day.ts";
import { currentBook } from "../../model/book.ts";
import { exportFile, fileName, notesOn } from "../../model/export.ts";
import { useApp, useStore } from "../../ui/context.tsx";

/**
 * The row under More that saves the economy as a file in pefigo's format. It
 * is made from what this device has, so it works offline, and for someone who
 * may only look.
 */
export function ExportFileRow({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const { toast } = useApp();
  const run = () => {
    const book = currentBook(store, economy.id);
    if (!book) return;
    const name = fileName(economy.name, dateOf(today()));
    saveJson(name, exportFile(book, Date.now()));
    toast({ text: [`Saved as ${name}.`, ...notesOn(book)].join(" ") });
  };
  return (
    <li>
      <button type="button" class="row-link" onClick={run}>
        <span>
          Export in pefigo’s format
          <small>A copy of everything, as a file that pefi can import again</small>
        </span>
      </button>
    </li>
  );
}
