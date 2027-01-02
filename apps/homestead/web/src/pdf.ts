// Showing PDFs, which PDF.js does. It's large, so the page only loads it when
// someone opens a manual: everything that needs it goes through here.
import { part } from "platform/updates.ts";

/** A PDF that's open. Pages are counted from 1. */
export interface Pdf {
  pages: number;
  /** How tall a page is for its width. */
  shape(page: number): Promise<number>;
  /** The text on a page, in the order that it's in the PDF. A scan has none. */
  text(page: number): Promise<string>;
  /** Draws a page on a canvas, that many pixels wide. */
  draw(page: number, canvas: HTMLCanvasElement, width: number): Drawing;
  /** Lets go of what it holds. Nothing can be asked of it afterwards. */
  close(): void;
}

export interface Drawing {
  /** Rejects if it couldn't be drawn, or was stopped. */
  done: Promise<void>;
  stop(): void;
}

/** Opens a PDF. Rejects if it isn't one that can be read, such as one with a password. */
export async function openPdf(data: ArrayBuffer): Promise<Pdf> {
  const { open } = await part(() => import("./pdfjs.ts"));
  return open(data);
}
