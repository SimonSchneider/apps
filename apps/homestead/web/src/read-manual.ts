// Reading the text out of a manual, which takes PDF.js.
import type { Store } from "platform/sync/store.ts";
import type { Uploads } from "platform/uploads/uploads.ts";
import { toWords, type Manual } from "./manuals.ts";
import { openPdf, type Pdf } from "./pdf.ts";

/** The manuals whose text is being read, so that none is read twice at once. */
const reading = new Set<string>();

/**
 * Reads the text out of a manual and keeps it with it, unless it has one. It
 * takes a PDF that's open, or opens it. A scan has no text, which is kept too,
 * so that nobody tries again. Returns whether the manual has its text now.
 */
export async function keepWords(store: Store, uploads: Uploads, manual: Manual, open?: Pdf): Promise<boolean> {
  if (manual.words) return true;
  if (reading.has(manual.id) || !store.can("editor", manual.scope)) return false;
  reading.add(manual.id);
  let pdf = open;
  try {
    if (!pdf) {
      const data = await uploads.read(manual.upload);
      if (!data) return false;
      pdf = await openPdf(await data.arrayBuffer());
    }
    const pages: string[] = [];
    for (let n = 1; n <= pdf.pages; n++) pages.push(await pdf.text(n));
    const words = await uploads.add(new Blob([toWords(pages)], { type: "text/plain" }));
    // As it is now: someone else may have read it meanwhile, or deleted it.
    const now = store.get("file", manual.id);
    if (now && !now.words) store.update(now, { words });
    return true;
  } catch {
    // One that can't be opened, such as one with a password. Whoever opens it next tries again.
    return false;
  } finally {
    if (!open) pdf?.close();
    reading.delete(manual.id);
  }
}
