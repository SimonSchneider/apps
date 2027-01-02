// The app's Web Worker is the part of PDF.js that reads a PDF, so that the
// page doesn't stand still while it does. pdfjs.ts starts it.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
