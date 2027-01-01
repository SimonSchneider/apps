// What the screens for the account and for signing in are built from.
import type { ComponentChildren } from "preact";
import { goBack } from "platform/ui/router.tsx";
import { useApp } from "./context.tsx";
import { Header } from "./widgets.tsx";

export function Screen(props: { title: string; back?: string; children: ComponentChildren }) {
  return (
    <main class="view account">
      <Header title={props.title} onBack={props.back === undefined ? undefined : () => goBack(props.back!)} />
      {props.children}
    </main>
  );
}

export function Section(props: { title: string; text: string; children: ComponentChildren }) {
  return (
    <section class="account-section" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p class="hint">{props.text}</p>
      {props.children}
    </section>
  );
}

/** Something to pass on. */
export function Copy(props: { label: string; text: string; value: string }) {
  const { toast } = useApp();
  const copy = () =>
    navigator.clipboard.writeText(props.value).then(
      () => toast("Copied"),
      () => toast("That couldn’t be copied. Select it instead."),
    );
  return (
    <div class="copy">
      <label class="field">
        <span>{props.text}</span>
        <input readOnly value={props.value} aria-label={props.label} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button type="button" class="btn small" aria-label={`Copy: ${props.label}`} onClick={() => void copy()}>
        Copy
      </button>
    </div>
  );
}

/** For people who aren't signed in. */
export function Welcome(props: { text?: ComponentChildren; children: ComponentChildren }) {
  const text = props.text ?? "Sign in to sync your workouts between your devices.";
  return (
    <main class="view welcome">
      <img src="/icon.svg" alt="" width="96" height="96" />
      <h1>Workout</h1>
      <p class="hint">{text}</p>
      {props.children}
      <a class="link" href="/">
        Continue without an account
      </a>
    </main>
  );
}
