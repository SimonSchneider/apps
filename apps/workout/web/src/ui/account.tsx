// What the screens for the account and for signing in are built from.
import type { ComponentChildren } from "preact";
import { useApp } from "./context.tsx";
import { Header } from "./widgets.tsx";

export function Screen(props: { title: string; back?: string; children: ComponentChildren }) {
  return (
    <main class="view account">
      <Header title={props.title} back={props.back} />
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

/** Something to pass on. The button says what it copies, as there may be two of them. */
export function Copy(props: { label: string; text: string; value: string; what: "link" | "token" | "address" }) {
  const { toast } = useApp();
  const copy = () =>
    navigator.clipboard.writeText(props.value).then(
      () => toast(`${props.what[0]!.toUpperCase()}${props.what.slice(1)} copied`),
      () => toast("That couldn’t be copied. Select it instead."),
    );
  return (
    <div class="copy">
      <label class="field">
        <span>{props.text}</span>
        <input readOnly value={props.value} aria-label={props.label} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button type="button" class="btn small" onClick={() => void copy()}>
        Copy {props.what}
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
