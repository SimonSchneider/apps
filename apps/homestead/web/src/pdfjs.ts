// What the app uses of PDF.js. Only pdf.ts takes this in, and only when it's
// needed, so that it's a script of its own.
//
// It's the build for older browsers, as a tablet that stays at the cottage is
// seldom a new one.
import { getDocument, PDFWorker } from "pdfjs-dist/legacy/build/pdf.mjs";
import { bareWorker } from "platform/worker.ts";
import type { Pdf } from "./pdf.ts";

export async function open(data: ArrayBuffer): Promise<Pdf> {
  // Each has a worker of its own, which ends with it.
  const port = await bareWorker();
  // Its types say that a worker can't be given, which its own documentation does.
  const worker = new PDFWorker({ port } as unknown as ConstructorParameters<typeof PDFWorker>[0]);
  const close = () => {
    worker.destroy();
    port.terminate();
  };
  try {
    const loading = getDocument({ data, worker });
    const doc = await loading.promise;
    return {
      pages: doc.numPages,
      async shape(n) {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
        return height / width;
      },
      async text(n) {
        const { items } = await (await doc.getPage(n)).getTextContent();
        return items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
      },
      draw(n, canvas, width) {
        let stopped = false;
        let stop = () => {};
        const done = (async () => {
          const page = await doc.getPage(n);
          if (stopped) throw new Error("stopped");
          const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          const task = page.render({ canvas, viewport });
          stop = () => task.cancel();
          await task.promise;
        })();
        return {
          done,
          stop() {
            stopped = true;
            stop();
          },
        };
      },
      close() {
        void loading.destroy().finally(close);
      },
    };
  } catch (err) {
    close();
    throw err;
  }
}
