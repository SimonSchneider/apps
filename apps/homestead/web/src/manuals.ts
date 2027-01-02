// Manuals: PDFs of a place or a thing. For search, a device reads the text
// out of a manual once (read-manual.ts) and keeps it as a file of its own next
// to the PDF, so that every device has it, also one that never opened the
// manual. The server takes this in too, so nothing here is of the browser.
import type { Row } from "platform/sync/store.ts";
import type { Uploads } from "platform/uploads/uploads.ts";

export type Manual = Row<"file">;

export const PDF = "application/pdf";

export const isManual = (file: Pick<Manual, "format">): boolean => file.format === PDF;

/**
 * How the file with a manual's text starts, which is how the server knows one:
 * see server/app.ts. After it come the pages, with a form feed between them
 * and only single spaces in them.
 */
export const WORDS_HEAD = "%TEXT-1\n";
const NEXT_PAGE = "\f";

/** The most text of one manual that's kept, in letters. A thousand full pages fit. */
const MOST = 3_000_000;

/** The file with the text of these pages. What doesn't fit is left out from the end. */
export function toWords(pages: readonly string[]): string {
  let room = MOST;
  const kept = pages.map((page) => {
    const text = page.replace(/\s+/g, " ").trim().slice(0, room);
    room -= text.length;
    return text;
  });
  return WORDS_HEAD + kept.join(NEXT_PAGE);
}

/** The pages in a file with a manual's text, or none if it isn't one. */
export const fromWords = (words: string): string[] => (words.startsWith(WORDS_HEAD) ? words.slice(WORDS_HEAD.length).split(NEXT_PAGE) : []);

/** A page of a manual, as search looks in it. */
export interface Page {
  text: string;
  /** In lower case, which is made once. */
  low: string;
}

/** The pages that were read on this device, by the id of the file with the text. It never changes. */
const read = new Map<string, Page[]>();

/** The text of a manual's pages, or undefined if it has none yet or it isn't on this device. */
export async function pagesOf(uploads: Pick<Uploads, "read">, manual: Pick<Manual, "words">): Promise<Page[] | undefined> {
  if (!manual.words) return undefined;
  let pages = read.get(manual.words);
  if (!pages) {
    const data = await uploads.read(manual.words);
    if (!data) return undefined;
    pages = fromWords(await data.text()).map((text) => ({ text, low: text.toLowerCase() }));
    read.set(manual.words, pages);
  }
  return pages;
}
