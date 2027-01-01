// Short messages that go away by themselves, often with a way to undo what was
// just done. The app shows them with <Toasts>, once, and gives .toast its look.
import { useEffect, useRef, useState } from "preact/hooks";

export interface Toast {
  text: string;
  action?: { label: string; run: () => void } | undefined;
}

/** Long enough to decide about what a message offers, which is often the only way back. */
const TO_DECIDE = 10_000;
/** A message goes after this long even with the pointer left on it, as a new version of the app waits for it. */
const LONGEST = 60_000;

/** How many milliseconds a message stays: as long as its text takes to read, and longer to use what it offers. */
const time = ({ text, action }: Toast): number => Math.max(4000 + 60 * text.length, action ? TO_DECIDE : 0);

let current: Toast | undefined;
/** Counts down to when the message goes. */
let timer: ReturnType<typeof setTimeout>;
/** Ends it however long it was held. */
let limit: ReturnType<typeof setTimeout>;
let draw: (() => void) | undefined;
/** What holds the message: the pointer on it, or the focus inside it. Someone is reading it or about to use it. */
const held = { pointer: false, focus: false };

/** Counts down from the start, unless the message is held. */
function count(): void {
  clearTimeout(timer);
  if (current && draw && !held.pointer && !held.focus) timer = setTimeout(() => showToast(undefined), time(current));
}

/** Holds the message or lets go of it. It then gets its whole time again. */
function hold(by: Partial<typeof held>): void {
  Object.assign(held, by);
  count();
}

/** Shows a message, in place of the one that's there. */
export function showToast(toast: Toast | undefined): void {
  clearTimeout(limit);
  // One that takes the place of another is under the same pointer. A message that's gone isn't told that the pointer left.
  if (!current || !toast) held.pointer = held.focus = false;
  current = toast;
  if (toast && draw) limit = setTimeout(() => showToast(undefined), LONGEST);
  count();
  draw?.();
}

/** Whether a message is showing. It may offer to undo something, so this is no time to load the page again. */
export const toasting = (): boolean => current !== undefined;

export function Toasts(props: { actionClass?: string }) {
  const [, render] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    draw = () => render((n) => n + 1);
    if (current) showToast(current); // from before this was on screen
    return () => (draw = undefined);
  }, []);
  // A button that had the focus may be gone with the message it belonged to, and nothing says so.
  useEffect(() => {
    if (held.focus && !box.current?.contains(document.activeElement)) hold({ focus: false });
  });
  if (!current) return null;
  const { text, action } = current;
  return (
    <div
      class="toast"
      role="status"
      ref={box}
      // Not when the pointer enters: a message that shows up under a pointer that rests there would never go.
      onPointerMove={() => held.pointer || hold({ pointer: true })}
      onPointerDown={() => held.pointer || hold({ pointer: true })}
      onPointerLeave={() => hold({ pointer: false })}
      onFocusIn={() => hold({ focus: true })}
      onFocusOut={() => hold({ focus: false })}
    >
      <span>{text}</span>
      {action && (
        <button
          type="button"
          class={props.actionClass}
          onClick={() => {
            showToast(undefined);
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
