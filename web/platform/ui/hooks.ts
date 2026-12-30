import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { Store } from "../sync/store.ts";

/** Renders again whenever something changes that isn't state, and returns it. */
export function useChanges<T extends { subscribe: (changed: () => void) => () => void; version?: number }>(source: T): T {
  const [, render] = useState(0);
  const { version } = source;
  useEffect(() => {
    // It may have changed since the first render, as effects run a bit later.
    if (source.version !== version) render((n) => n + 1);
    return source.subscribe(() => render((n) => n + 1));
  }, [source]);
  return source;
}

/** What an app's screens all need, such as the store, and the hooks to get it. */
export function appContext<App extends { store: Store }>() {
  const AppContext = createContext<App | undefined>(undefined);
  function useApp(): App {
    const app = useContext(AppContext);
    if (!app) throw new Error("useApp outside the app");
    return app;
  }
  /** The store, rendering again whenever anything in it changes. */
  const useStore = (): Store => useChanges(useApp().store);
  return { AppContext, useApp, useStore };
}

/** Whether a media query matches, such as whether there's room for another layout. */
export function useMedia(query: MediaQueryList): boolean {
  const [matches, setMatches] = useState(query.matches);
  useEffect(() => {
    const update = () => setMatches(query.matches);
    update(); // it may have changed since the first render
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return matches;
}
