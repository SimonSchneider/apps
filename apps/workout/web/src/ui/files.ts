// Backups as files, in the format that the app has always had.
import { plural } from "./widgets.tsx";
import type { App } from "./context.tsx";

/** Saves something as a file on this device. */
export function download(name: string, contents: unknown): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(contents)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD

export function exportData({ log }: App): void {
  download(`workout-${today()}.json`, { app: "workout", version: 1, records: log.export() });
}

export function importData({ log, toast }: App): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.addEventListener("change", async () => {
    try {
      const data = JSON.parse(await input.files![0]!.text());
      if (data?.app !== "workout" || !Array.isArray(data.records)) throw new Error("not a backup");
      const { changed, unreadable } = log.import(data.records);
      const left = unreadable ? `. ${plural(unreadable, "record")} couldn’t be read` : "";
      toast((changed ? `Imported ${plural(changed, "record")}` : "Nothing new in that file") + left);
    } catch {
      toast("That file is not a workout backup");
    }
  });
  input.click();
}
