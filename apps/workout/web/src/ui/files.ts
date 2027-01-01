// Backups as files, in the format that the app has always had.
import { savedAs } from "platform/english.tsx";
import { saveJson } from "platform/ui/save.ts";
import { openBackup, savedLog } from "../log/file.ts";
import { plural } from "./widgets.tsx";
import type { App } from "./context.tsx";

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD

export function exportData({ log, toast }: App): void {
  const name = `workout-${today()}.json`;
  saveJson(name, savedLog(log));
  toast(savedAs(name));
}

export function importData({ log, toast }: App): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    try {
      const { changed, unreadable } = openBackup(log, await input.files![0]!.text());
      const left = unreadable ? `. ${plural(unreadable, "record")} couldn’t be read` : "";
      toast((changed ? `Imported ${plural(changed, "record")}` : "Nothing new in that file") + left);
    } catch {
      toast("That file is not a workout backup");
    }
  });
  input.click();
}
