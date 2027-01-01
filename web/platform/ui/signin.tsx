// The screens for signing in, and for joining with an invitation.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api, loginUrl, providerUrl, type InvitePreview, type SignInOptions } from "../api.ts";
import { app } from "../app.ts";
import { errorMessage, passkeyError } from "../errors.ts";
import { canUsePasskeys, createPasskey, signInWithPasskey } from "../passkeys.ts";
import { HttpError } from "../sync/syncer.ts";
import { match, navigate } from "./router.tsx";

const isMissing = (err: unknown): boolean => err instanceof HttpError && err.status === 404;

/** For people who aren't signed in. `asked` is when they chose to sign in, rather than just opened the app. */
export function SignIn(props: { returnTo: string; asked?: boolean; offline?: boolean }) {
  const { returnTo } = props;
  const { texts, look } = app;
  const { classes, Welcome } = look;
  const t = texts.signIn;
  const [offline, setOffline] = useState(props.offline ?? false);
  const [options, setOptions] = useState<SignInOptions>();
  const [invite, setInvite] = useState<InvitePreview>();
  const [error, setError] = useState<string>();
  const token = match("/invite/:token", returnTo)?.["token"];

  useEffect(() => {
    if (offline) return;
    void (async () => {
      try {
        const got = await api.signInOptions();
        // Where the provider is the only way, whoever chose to sign in goes straight to it. Someone with an invitation first reads who it's from.
        if (props.asked && got.provider && !got.passkeys && !token) return location.replace(providerUrl(returnTo));
        if (token) {
          await api.previewInviteToNewcomer(token).then(setInvite, (err) => {
            if (!isMissing(err)) throw err;
            setError(texts.invite.usedUp);
          });
        }
        setOptions(got);
      } catch {
        setOffline(true);
      }
    })();
  }, []);

  if (offline) {
    return (
      <Welcome text={t.offline}>
        <button type="button" class={classes.primary} onClick={() => location.reload()}>
          {t.retry}
        </button>
      </Welcome>
    );
  }
  if (!options) return null;
  const provider = (label: string, look: string) => (
    <a class={`${classes.link} ${look}`.trim()} href={providerUrl(returnTo)}>
      {label}
    </a>
  );
  if (!options.passkeys) {
    return (
      <Welcome text={invite && texts.invite.to(invite)}>
        {error && <p class={classes.error}>{error}</p>}
        {provider(t.signIn, classes.primary)}
      </Welcome>
    );
  }
  if (!canUsePasskeys()) {
    return <Welcome text={options.provider ? undefined : t.unsupported}>{options.provider && provider(t.signIn, classes.primary)}</Welcome>;
  }
  // An invitation to an account only, or one that's used up, has nothing for someone who has an account.
  const next = token && !invite?.scope ? "/" : returnTo;
  const signIn = (look: string) => <Action label={options.provider ? t.withPasskey : t.signIn} class={look} run={signInWithPasskey} then={() => location.assign(next)} />;
  const create = (by: Parameters<typeof createPasskey>[0]) => createPasskey(by, app.name, texts.passkeys.unknown);
  if (options.setup) {
    return (
      <Welcome text={t.first}>
        <NewAccount code action={t.createAccount} create={(name, code) => create({ setup: code, name })} then={() => location.assign(next)} />
        {options.provider && provider(t.anotherWay, classes.other)}
      </Welcome>
    );
  }
  if (invite && token) {
    return (
      <Welcome text={texts.invite.to(invite)}>
        <NewAccount action={t.createAndJoin} create={(name) => create({ invite: token, name })} then={(made) => location.assign(made.scope ? app.joined!(made.type!, made.scope) : "/")} />
        <p class="hint">{t.haveAccount}</p>
        {signIn(classes.other)}
        {options.provider && provider(t.anotherWay, classes.other)}
      </Welcome>
    );
  }
  return (
    <Welcome>
      {error && <p class={classes.error}>{error}</p>}
      {signIn(classes.primary)}
      {options.provider ? provider(t.anotherWay, classes.other) : <p class="hint">{t.newHere}</p>}
    </Welcome>
  );
}

/**
 * Opened from a link that adds a passkey to an account. toApp is for an app that
 * needs an account: a link that's no good then leads on to the app. In the other
 * apps, Welcome has the way on already, for going on without an account.
 */
export function AddByLink({ token, toApp }: { token: string; toApp: boolean }) {
  const { texts, look } = app;
  const { classes, Welcome } = look;
  const t = texts.link;
  const [name, setName] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(
    () =>
      void api.previewPasskeyLink(token).then(
        (l) => setName(l.name),
        (err) => setError(isMissing(err) ? t.usedUp : errorMessage(err)),
      ),
    [token],
  );
  if (error) {
    return (
      <Welcome text={error}>
        {toApp && (
          <a class={`${classes.link} ${classes.other}`.trim()} href="/">
            {t.toApp}
          </a>
        )}
      </Welcome>
    );
  }
  if (!name) return null;
  return (
    <Welcome text={t.text(name)}>
      {canUsePasskeys() ? (
        <Action label={t.add} class={classes.primary} run={() => createPasskey({ link: token }, app.name, texts.passkeys.unknown)} then={() => location.assign("/")} />
      ) : (
        <p class={classes.error}>{t.unsupported}</p>
      )}
    </Welcome>
  );
}

function NewAccount<T>(props: { code?: boolean; action: string; create: (name: string, code: string) => Promise<T>; then: (result: T) => void }) {
  const t = app.texts.signIn;
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      {props.code && (
        <label class="field">
          <span>{t.setupCode}</span>
          <input type="password" value={code} autocomplete="off" onInput={(e) => setCode(e.currentTarget.value)} />
        </label>
      )}
      <label class="field">
        <span>{t.name}</span>
        <input value={name} maxLength={100} autocomplete="name" onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <Action label={props.action} class={app.look.classes.primary} submit disabled={!name.trim() || (props.code && !code)} run={() => props.create(name.trim(), code.trim())} then={props.then} />
      <p class="hint">{t.noPassword}</p>
    </form>
  );
}

/** A button for something with a passkey, which takes a while and may fail. */
function Action<T>(props: { label: string; class: string; submit?: boolean; disabled?: boolean | undefined; run: () => Promise<T>; then: (result: T) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      props.then(await props.run());
    } catch (err) {
      setError(passkeyError(err));
      setBusy(false);
    }
  };
  return (
    <>
      <button type={props.submit ? "submit" : "button"} class={props.class} disabled={busy || props.disabled} onClick={() => void run()}>
        {props.label}
      </button>
      {error && (
        <p class={app.look.classes.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** An invitation to something, for someone who is signed in. */
export function Invite(props: { token: string; onAccepted: () => void }) {
  const { texts, look } = app;
  const t = texts.invite;
  const [invite, setInvite] = useState<InvitePreview>();
  const [error, setError] = useState<string>();
  const failed = (err: unknown) => {
    if (err instanceof HttpError && err.status === 401) location.href = loginUrl();
    else setError(isMissing(err) ? t.usedUp : errorMessage(err));
  };
  useEffect(() => void api.previewInvite(props.token).then(setInvite, failed), [props.token]);
  const here = useRef(true);
  useEffect(() => () => void (here.current = false), []);
  const join = ({ type, scope }: InvitePreview) =>
    void api.acceptInvite(props.token).then(() => {
      props.onAccepted();
      // Whoever went elsewhere meanwhile, such as to the account, stays there.
      if (here.current) navigate(app.joined!(type, scope), { replace: true });
    }, failed);
  let content: ComponentChildren;
  if (error) content = <p class="empty">{error}</p>;
  else if (invite) {
    const text = t.to(invite);
    content = (
      <div class="empty">
        {typeof text === "string" ? <p>{text}</p> : text}
        <button type="button" class={look.classes.main} onClick={() => join(invite)}>
          {t.join(invite.name)}
        </button>
      </div>
    );
  }
  return (
    <look.Screen title={t.title} back="/">
      {content}
    </look.Screen>
  );
}
