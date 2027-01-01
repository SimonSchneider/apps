import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { useDragToClose } from "./dismiss.ts";

/**
 * A dialog that closes with Escape, with a tap next to it, and by dragging it
 * down. Render it only while it's open. The app gives .sheet its look, and what's
 * in it: usually a title, and a way to close it that people see. When it goes
 * away, the keyboard is back on what opened it.
 */
export function Dialog(props: { label?: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const here = useRef(true);
  useDragToClose(ref, props.onClose);
  useEffect(() => {
    const dialog = ref.current!;
    // Opening focuses the first control. That should be one of the contents, rather than the close button before them.
    const head = dialog.querySelector<HTMLElement>("[data-head]");
    if (head) head.inert = true;
    dialog.showModal();
    if (head) head.inert = false;
  }, []);
  // The browser gives the focus back when a dialog closes, but not when it's just taken out of the page.
  // A layout effect, as that one is cleaned up while the dialog is still there. Nobody needs to hear that it closed then.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    return () => {
      here.current = false;
      dialog.close();
    };
  }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={props.label} onClose={() => here.current && props.onClose()} onClick={(e) => e.target === ref.current && props.onClose()}>
      {props.children}
    </dialog>
  );
}
