import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";

const LONG = 450; // milliseconds
const SLOP = 10; // pixels that a finger may move meanwhile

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
  const stop = () => clearTimeout(timer.current);
  const hold = () => {
    stop();
    if (held.current) return;
    held.current = true;
    navigator.vibrate?.(10);
    props.onHold();
  };
  return (
    <button
      type="button"
      class={props.class}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onPointerDown={(e) => {
        held.current = false;
        if (e.button !== 0) return;
        from.current = { x: e.clientX, y: e.clientY };
        stop();
        timer.current = setTimeout(hold, LONG);
      }}
      onPointerMove={(e) => Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > SLOP && stop()}
      onPointerUp={stop}
      onPointerCancel={stop}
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
