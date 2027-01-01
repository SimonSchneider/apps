// What an app for a phone offers the web app inside it. ios/ has one for iPhone:
// it shows the web app in a web view, and answers what the web app asks it, such
// as to save something in Apple Health. In a browser there's nothing to ask.

/** Asks the app around the web app for something, and returns its answer. */
export type Ask = (message: object) => Promise<unknown>;

interface Handler {
  postMessage(message: unknown): Promise<unknown>;
}

/**
 * Whoever answers to a name in the app around the web app, or undefined if the
 * web app is in a browser, or the app is one that doesn't know the name.
 */
export function native(name: string): Ask | undefined {
  const handler = (globalThis as { webkit?: { messageHandlers?: Record<string, Handler | undefined> } }).webkit?.messageHandlers?.[name];
  return handler && ((message) => handler.postMessage(message));
}
