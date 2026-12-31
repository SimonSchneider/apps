// Saving a file on the device: an export, a backup.

/** Saves a file on this device under a name, as a download. */
export function saveFile(name: string, file: Blob): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // The browser reads it after the click, so it is kept for a while.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Saves something as a JSON file on this device. */
export function saveJson(name: string, contents: unknown): void {
  saveFile(name, new Blob([JSON.stringify(contents)], { type: "application/json" }));
}
