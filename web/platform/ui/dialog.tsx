import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import { useDragToClose } from "./dismiss.ts";

/**
 * A dialog that closes with Escape, with a tap next to it, and by dragging it
 * down. Render it only while it's open. The app gives .sheet its look, and what's
 * in it: usually a title, and a way to close it that people see. Screen readers
 * call it by its label, or else by its first heading.
 *
 * Opening it puts the keyboard on its first control, or on the one that has
 * `autofocus`: where the first is what can't be undone, that's the way out.
 * When it goes away, the keyboard is back on what opened it.
 */
export function Dialog(props: { label?: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const here = useRef(true);
  useDragToClose(ref, props.onClose);
  // Escape says so at once, and only once. The browser's own word that it closed comes a moment later, and whoever
  // opened it again in between would still have it as open, and then lose it.
  const told = useRef(false);
  const close = () => {
    if (told.current) return;
    told.current = true;
    props.onClose();
  };
  useEffect(() => {
    const dialog = ref.current!;
    if (!props.label) name(dialog, heading);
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
    <dialog ref={ref} class="sheet" aria-label={props.label} onCancel={(e) => e.target === ref.current && close()} onClose={() => here.current && close()} onClick={(e) => e.target === ref.current && props.onClose()}>
      {props.children}
    </dialog>
  );
}

/** Names a dialog by its first heading, if it has one. */
function name(dialog: HTMLDialogElement, id: string): void {
  const heading = dialog.querySelector("h1, h2, h3");
  if (!heading) return;
  heading.id ||= id;
  dialog.setAttribute("aria-labelledby", heading.id);
}
