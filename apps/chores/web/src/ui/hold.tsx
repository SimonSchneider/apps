import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";

const LONG = 450; // milliseconds
const SLOP = 10; // pixels that a finger may move meanwhile

/**
 * What a button that is only a drawing says to a mouse that rests on it. Not on
 * a phone, where nothing rests, and a screen reader would say the label twice.
 */
export const hint = (label: string): string | undefined => (matchMedia("(hover: hover)").matches ? label : undefined);

/** How long after the finger lifted its click may still come, in milliseconds. */
const AFTER = 500;

/**
 * Lifting the finger after a hold isn't a tap on what the hold put under it.
 * Takes away what the browser makes of that release, until the next press.
 * Where nothing comes, as on phones whose own long press ends the touch, it
 * does nothing.
 */
function swallowRelease(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const swallow = (e: Event) => {
    // A click without a pointer is a keyboard's or a screen reader's, and meant.
    if (e.type === "click" && (e as MouseEvent).detail === 0) return end();
    // Without the touch's end, the browser makes no mouse events and no click of it.
    if (e.cancelable) e.preventDefault();
    if (e.type === "touchend") return;
    // A mouse button that goes down only now is the touch's. It would move the focus.
    e.stopPropagation();
    if (e.type === "click") end();
  };
  const soon = () => (timer ??= setTimeout(end, AFTER));
  const listen = (on: boolean) => {
    const set = on ? addEventListener : removeEventListener;
    for (const type of ["touchend", "mousedown", "click"]) set(type, swallow, true);
    for (const type of ["pointerup", "pointercancel"]) set(type, soon, true);
    for (const type of ["pointerdown", "keydown"]) set(type, end, true);
  };
  const end = () => {
    clearTimeout(timer);
    listen(false);
  };
  listen(true);
}

/**
 * A button that does one thing with a tap, and another when it's held or
 * clicked with the right mouse button. What holding does has to be possible
 * somewhere else too, as not everyone can or knows.
 */
export function HoldButton(props: { label: string; class: string; disabled?: boolean; pressed?: boolean | undefined; onTap: () => void; onHold: () => void; children: ComponentChildren }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const from = useRef({ x: 0, y: 0 });
  /** The click that comes when a held button is let go isn't a tap. */
  const held = useRef(false);
  /** Whether the finger or the mouse button is down on it. */
  const down = useRef(false);
  const stop = () => clearTimeout(timer.current);
  const lift = () => {
    down.current = false;
    stop();
  };
  const hold = () => {
    stop();
    if (held.current) return;
    held.current = true;
    navigator.vibrate?.(10);
    if (down.current) swallowRelease();
    props.onHold();
  };
  return (
    <button
      type="button"
      class={props.class}
      aria-label={props.label}
      title={hint(props.label)}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onPointerDown={(e) => {
        held.current = false;
        if (e.button !== 0) return;
        from.current = { x: e.clientX, y: e.clientY };
        down.current = true;
        stop();
        timer.current = setTimeout(hold, LONG);
      }}
      onPointerMove={(e) => Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > SLOP && stop()}
      onPointerUp={lift}
      onPointerCancel={lift}
      onPointerLeave={stop}
      onContextMenu={(e) => {
        e.preventDefault();
        hold();
      }}
      onClick={(e) => {
        stop();
        // A keyboard's click comes without a pointer.
        if (held.current && e.detail !== 0) return;
        props.onTap();
      }}
    >
      {props.children}
    </button>
  );
}
