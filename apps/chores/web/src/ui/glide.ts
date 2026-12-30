import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

const TIMING: KeyframeAnimationOptions = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };

interface Before {
  tops: Map<string, number>;
  /** The chores that move, with how they looked and whether they were done. */
  moving: { id: string; done: boolean; copy: HTMLElement | undefined }[];
}

/**
 * Lets chores glide to their new places in the element, where groups have a
 * data-group and chores a data-chore. The list itself changes at once, so the
 * next tap doesn't have to wait. Call what this returns right before a change,
 * with the chores that move and whether they were done.
 */
export function useGlide(ref: RefObject<HTMLElement | null>): (moving: Map<string, boolean>) => void {
  const before = useRef<Before>(undefined);
  const running = useRef<Animation[]>([]);
  const stop = () => {
    for (const a of running.current.splice(0)) a.cancel();
  };
  useLayoutEffect(() => stop, []);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = undefined;
    if (!was || !ref.current) return;
    // Where things are now has to be measured without what still moves.
    stop();
    const root = ref.current;
    const places = visible(root);
    const animate = (el: Element, frames: Keyframe[], options = TIMING) => {
      const animation = el.animate(frames, options);
      running.current.push(animation);
      return animation;
    };
    const now = new Map([...places].map(([key, el]) => [key, top(el)]));
    const moved = (key: string) => (was.tops.has(key) && now.has(key) ? was.tops.get(key)! - now.get(key)! : undefined);
    for (const [key, el] of places) {
      // A group takes its chores along.
      const group = el.dataset["chore"] ? el.closest<HTMLElement>("[data-group]")! : undefined;
      const by = moved(key);
      // A chore that moves stays clear, also if its group is new.
      if (by === undefined) animate(was.moving.some(({ id }) => el.querySelector(`[data-chore="${id}"]`)) ? el.querySelector("summary")! : el, [{ opacity: 0 }, { opacity: 1 }]);
      else {
        const rest = by - (group ? (moved(keyOf(group)) ?? 0) : 0);
        const front = was.moving.some(({ id }) => el.dataset["chore"] === id) ? { zIndex: 1 } : {};
        if (rest !== 0) animate(el, [{ transform: `translateY(${rest}px)`, ...front }, { transform: "none", ...front }]);
      }
    }
    for (const { id, done, copy } of was.moving) {
      const row = places.get(`chore ${id}`);
      if (row) {
        // It passes over other groups, which would cut it off or cover it.
        const group = row.closest<HTMLElement>("[data-group]")!;
        const over = animate(group, [{ zIndex: 1 }, { zIndex: 1 }]);
        group.classList.add("over");
        over.onfinish = over.oncancel = () => group.classList.remove("over");
        const icon = done && row.querySelector(".tick .icon");
        if (icon) {
          const ticked = { color: "var(--on-accent)", background: "var(--accent)" };
          animate(icon, [ticked, { ...ticked, offset: 0.6 }, { color: "transparent", background: "transparent" }], { duration: 700 });
        }
        continue;
      }
      // Its new place is in a closed group, so a copy goes there and vanishes.
      const hidden = root.querySelector(`[data-chore="${id}"]`) ?? root.querySelector(`[data-done="${id}"]`);
      const summary = hidden?.closest("details")?.querySelector("summary");
      const from = was.tops.get(`chore ${id}`);
      if (!copy || !summary || from === undefined) continue;
      copy.classList.add("gliding");
      copy.classList.toggle("ticked", done);
      copy.ariaHidden = "true";
      copy.inert = true;
      // Its countdown is over.
      copy.querySelector(".countdown")?.remove();
      copy.style.top = `${from - top(root)}px`;
      root.append(copy);
      const animation = animate(copy, [{ transform: "none", opacity: 1 }, { opacity: 1, offset: 0.5 }, { transform: `translateY(${top(summary) - from}px)`, opacity: 0 }]);
      animation.onfinish = animation.oncancel = () => copy.remove();
      animate(summary, [{ color: "var(--accent)" }, { color: "var(--accent)", offset: 0.5 }, {}], { duration: 900 });
    }
  });
  return (moving) => {
    if (!ref.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const places = visible(ref.current);
    before.current = {
      tops: new Map([...places].map(([key, el]) => [key, top(el)])),
      moving: [...moving].map(([id, done]) => ({ id, done, copy: places.get(`chore ${id}`)?.cloneNode(true) as HTMLElement | undefined })),
    };
  };
}

const top = (el: Element) => el.getBoundingClientRect().top;
const keyOf = (el: HTMLElement) => (el.dataset["chore"] ? `chore ${el.dataset["chore"]}` : `group ${el.dataset["group"]}`);

/** The groups, and the chores in those that are open. */
function visible(root: HTMLElement): Map<string, HTMLElement> {
  return new Map([...root.querySelectorAll<HTMLElement>("[data-group], [data-group][open] [data-chore]")].map((el) => [keyOf(el), el]));
}
