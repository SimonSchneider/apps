// The home screen as it was last left, which static/start.js shows while the app
// starts the next time.
const KEY = "workout.home";

export function saveHome(owner: string, html: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ owner, html }));
  } catch {
    // No room or blocked: the next start is just less quick.
  }
}

export const forgetHome = (): void => localStorage.removeItem(KEY);

/** Draws the app in place of the saved screen, without the page jumping. */
export function replaceHome(root: HTMLElement, render: () => void): void {
  const top = root.querySelector("main")?.scrollTop ?? 0;
  root.replaceChildren();
  root.inert = false;
  render();
  const main = root.querySelector("main");
  if (main && top) main.scrollTop = top;
}
