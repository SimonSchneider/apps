import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";

const CHANGED = "app:navigate";

/** What a place in the browser's history remembers, for coming back to it. */
interface Place {
  /** How many of the app's own screens come before it. */
  depth?: number;
  /** The address of the screen that it was opened from. */
  from?: string;
  scroll?: number;
  /** What a screen wants to find again, such as a search. */
  kept?: unknown;
}

const place = (): Place => history.state ?? {};

// The browser would do it before the screen is there.
history.scrollRestoration = "manual";

let findScroller = (): Element | null | undefined => undefined;

/** What scrolls: the document, unless the app has a frame that something scrolls in. */
export const scroller = (): Element => findScroller() ?? document.scrollingElement!;

/** Tells what scrolls instead of the document, on the screens where something does. */
export function scrollIn(find: () => Element | null): void {
  findScroller = find;
}

/** Whether the screen that shows was come back to, and not opened. */
let returned = false;
addEventListener("popstate", () => (returned = true));

/** Whether the user came to this screen by going back to it, rather than by opening it. */
export const cameBack = (): boolean => returned;

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const { depth = 0, from } = place();
  returned = false;
  if (opts.replace) history.replaceState({ depth, from }, "", path);
  else {
    history.replaceState({ ...place(), scroll: scroller().scrollTop }, "");
    history.pushState({ depth: depth + 1, from: location.pathname }, "", path);
  }
  scroller().scrollTop = 0;
  dispatchEvent(new Event(CHANGED));
}

/**
 * Returns to the screen the user came from, or to a given one if the app was
 * opened here. Can then replace that screen with another. The browser takes a
 * moment to go back, so this says when it's there, for what the screen that's
 * left can't be shown after, such as deleting what it's about.
 */
export function goBack(otherwise: string, then?: string): Promise<void> {
  if (!place().depth) {
    navigate(then ?? otherwise, { replace: true });
    return Promise.resolve();
  }
  return new Promise((there) => {
    addEventListener(
      "popstate",
      () => {
        if (then) navigate(then, { replace: true });
        there();
      },
      { once: true },
    );
    history.back();
  });
}

/**
 * Goes to a screen next to this one, such as another tab, which isn't a step
 * to go back through. If this one was opened from that one, it returns there.
 */
export function goAside(path: string): void {
  if (place().from === path) history.back();
  else navigate(path, { replace: true });
}

/** Calls f whenever another screen opens. */
export function onNavigate(f: () => void): void {
  addEventListener("popstate", f);
  addEventListener(CHANGED, f);
}

/**
 * Goes to where the user was on this screen, after the page was loaded again.
 * A screen that they hadn't left before stays where it opens.
 */
export function restoreScroll(): void {
  const { scroll } = place();
  if (scroll !== undefined) requestAnimationFrame(() => (scroller().scrollTop = scroll));
}

/** Remembers something about this screen for when the user comes back to it. */
export function keep(value: unknown): void {
  history.replaceState({ ...place(), kept: value }, "");
}

export const kept = (): unknown => place().kept;

export const usePath = (): string => useAddress(() => location.pathname);

/** What's after the "?" in the address. */
export const useSearch = (): string => useAddress(() => location.search);

function useAddress(read: () => string): string {
  const [value, setValue] = useState(read);
  useEffect(() => {
    const update = () => setValue(read());
    update(); // it may have changed since the first render
    const returned = () => {
      const { scroll = 0 } = place();
      update();
      requestAnimationFrame(() => (scroller().scrollTop = scroll)); // once the screen has rendered
    };
    addEventListener("popstate", returned);
    addEventListener(CHANGED, update);
    return () => {
      removeEventListener("popstate", returned);
      removeEventListener(CHANGED, update);
    };
  }, []);
  return value;
}

/** Matches "/lists/:id" style patterns and returns the parameters. */
export function match(pattern: string, path: string): Record<string, string> | undefined {
  const want = pattern.split("/");
  const got = path.replace(/(.)\/$/, "$1").split("/");
  if (want.length !== got.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const value = got[i]!;
    if (part.startsWith(":") && value) params[part.slice(1)] = value;
    else if (part !== value) return undefined;
  }
  return params;
}

export function Link({
  onFollow = navigate,
  ...props
}: {
  href: string;
  class?: string | undefined;
  children: ComponentChildren;
  "aria-current"?: "page" | "true" | undefined;
  "aria-label"?: string;
  /** What to do instead of opening the address. */
  onFollow?: (href: string) => void;
}) {
  return (
    <a
      {...props}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onFollow(props.href);
      }}
    />
  );
}

/**
 * The way back at the top of a screen. It returns to where the screen was
 * opened from, as the device's own Back does, so that a list is where it was
 * left. Its address is the place above the screen, for when the app was
 * opened here.
 */
export function BackLink(props: { href: string; class?: string | undefined; children: ComponentChildren; "aria-label"?: string }) {
  return <Link {...props} onFollow={(href) => goBack(href)} />;
}
