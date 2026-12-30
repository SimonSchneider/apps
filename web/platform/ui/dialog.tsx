import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { useDragToClose } from "./dismiss.ts";

/**
 * A dialog that closes with Escape, with a tap next to it, and by dragging it
 * down. Render it only while it's open. The app gives .sheet its look, and what's
 * in it: usually a title, and a way to close it that people see.
 */
export function Dialog(props: { label?: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useDragToClose(ref, props.onClose);
  useEffect(() => {
    // Opening focuses the first control. That should be one of the contents, rather than the close button before them.
    const head = ref.current!.querySelector<HTMLElement>("[data-head]");
    if (head) head.inert = true;
    ref.current!.showModal();
    if (head) head.inert = false;
  }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={props.label} onClose={props.onClose} onClick={(e) => e.target === ref.current && props.onClose()}>
      {props.children}
    </dialog>
  );
}
