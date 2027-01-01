import { loginUrl } from "../api.ts";
import type { Store } from "../sync/store.ts";
import type { SyncStatus } from "../sync/syncer.ts";
import { useOutdated } from "../updates.ts";

/** What the banner says. Without the last ones, the app shows those things elsewhere. */
export interface BannerTexts {
  unsaved: string;
  retry: string;
  outdated: string;
  update: string;
  signedOut?: { text: string; signIn: string };
  offline?: (waiting: number) => string;
}

/** What someone should know or do about the app itself, if there's anything. */
export function Banner(props: { store: Store; status: SyncStatus | "local"; texts: BannerTexts; class: string; actionClass?: string }) {
  const { store, status, texts } = props;
  const outdated = useOutdated();
  const action = (text: string, run: () => void) => (
    <button type="button" class={props.actionClass} onClick={run}>
      {text}
    </button>
  );
  if (store.saveFailed) {
    return (
      <p class={props.class} role="alert">
        <span>{texts.unsaved}</span>
        {action(texts.retry, () => void store.retrySave())}
      </p>
    );
  }
  if (outdated) {
    return (
      <p class={props.class} role="status">
        <span>{texts.outdated}</span>
        {action(texts.update, () => void store.saved().then(() => location.reload(), () => {}))}
      </p>
    );
  }
  if (status === "signedOut" && texts.signedOut) {
    return (
      <p class={props.class} role="status">
        <span>{texts.signedOut.text}</span>
        <a class={props.actionClass} href={loginUrl()}>
          {texts.signedOut.signIn}
        </a>
      </p>
    );
  }
  if (status === "offline" && texts.offline) {
    return (
      <p class={props.class} role="status">
        {texts.offline(store.unsyncedCount)}
      </p>
    );
  }
  return null;
}
