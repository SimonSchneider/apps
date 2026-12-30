// Short messages that go away by themselves, often with a way to undo what was
// just done. The app shows them with <Toasts>, once, and gives .toast its look.
import { useEffect, useState } from "preact/hooks";

export interface Toast {
  text: string;
  action?: { label: string; run: () => void } | undefined;
}

let current: Toast | undefined;
let timer: ReturnType<typeof setTimeout>;
let draw: (() => void) | undefined;
/** How many milliseconds a message stays. */
let time = (_: Toast): number => 6000;

/** Shows a message, in place of the one that's there. */
export function showToast(toast: Toast | undefined): void {
  clearTimeout(timer);
  current = toast;
  if (toast && draw) timer = setTimeout(() => showToast(undefined), time(toast));
  draw?.();
}

/** Whether a message is showing. It may offer to undo something, so this is no time to load the page again. */
export const toasting = (): boolean => current !== undefined;

export function Toasts(props: { time?: (toast: Toast) => number; actionClass?: string }) {
  const [, render] = useState(0);
  useEffect(() => {
    if (props.time) time = props.time;
    draw = () => render((n) => n + 1);
    if (current) showToast(current); // from before this was on screen
    return () => (draw = undefined);
  }, []);
  if (!current) return null;
  const { text, action } = current;
  return (
    <div class="toast" role="status">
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
