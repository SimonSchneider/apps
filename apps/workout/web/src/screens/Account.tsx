import type { BackupToken } from "platform/api.ts";
import { useBackupTokens } from "platform/ui/backups.ts";
import { goBack, navigate } from "platform/ui/router.tsx";
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import { api, errorMessage, loginUrl, type Passkey } from "../api.ts";
import { canUsePasskeys, createPasskey, passkeyError } from "../passkeys.ts";
import { StatusContext, useApp, useStore } from "../ui/context.tsx";
import { exportData, importData } from "../ui/files.ts";
import { shortDate } from "../ui/format.ts";
import { Confirm, Header, plural } from "../ui/widgets.tsx";

export function Account() {
  const app = useApp();
  const { user, show, toast, signOut } = app;
  const status = useContext(StatusContext);
  const waiting = useStore().unsyncedCount;
  const [passkeys, setPasskeys] = useState(false);
  useEffect(() => void api.signInOptions().then((o) => setPasskeys(o.passkeys), () => {}), []);
  const files = (
    <Section title="Backup files" text="A file with everything you logged, to keep or to bring here from somewhere else.">
      <button type="button" class="btn small" onClick={() => exportData(app)}>
        Export backup
      </button>
      <button type="button" class="btn small" onClick={() => importData(app)}>
        Import backup
      </button>
    </Section>
  );
  if (!user) {
    return (
      <Screen title="Account">
        <p class="hint">Your workouts are only on this device. With an account they sync to your other devices, and stay if you lose this one.</p>
        <a class="btn primary" href={loginUrl("/")}>
          Sign in
        </a>
        {files}
      </Screen>
    );
  }
  const leave = () => void signOut().catch((err) => toast(errorMessage(err)));
  return (
    <Screen title="Account">
      <div>
        <strong class="who">{user.name || "Your account"}</strong>
        <p class="hint">
          {waiting > 0
            ? `${plural(waiting, "change")} waiting to sync`
            : { synced: "Everything is synced", syncing: "Syncing…", offline: "Can’t reach the sync server", signedOut: "Signed out. What you log stays on this device until you sign in.", local: "" }[status]}
        </p>
      </div>
      {status === "signedOut" ? (
        <a class="btn primary" href={loginUrl()}>
          Sign in
        </a>
      ) : (
        <>
          {passkeys && (
            <button type="button" class="btn" onClick={() => navigate("/account/passkeys")}>
              Passkeys
              <small>Sign in on other devices, or remove a lost one</small>
            </button>
          )}
          {passkeys && <InviteSomeone />}
          <Backups />
        </>
      )}
      {files}
      <button
        type="button"
        class="btn ghost danger-text"
        onClick={() =>
          waiting > 0
            ? show(<Confirm question="Sign out now?" text={`${plural(waiting, "change")} on this device haven’t reached the server yet and will be lost.`} action="Sign out anyway" onConfirm={leave} />)
            : leave()
        }
      >
        Sign out
      </button>
    </Screen>
  );
}

export function Screen(props: { title: string; back?: string; children: ComponentChildren }) {
  return (
    <main class="view account">
      <Header title={props.title} onBack={() => goBack(props.back ?? "/")} />
      {props.children}
    </main>
  );
}

function Section(props: { title: string; text: string; children: ComponentChildren }) {
  return (
    <section class="account-section" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p class="hint">{props.text}</p>
      {props.children}
    </section>
  );
}

/** Something to pass on. */
function Copy(props: { label: string; text: string; value: string }) {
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

function InviteSomeone() {
  const { toast } = useApp();
  const [link, setLink] = useState<string>();
  const invite = async () => {
    try {
      const { token } = await api.createAccountInvite();
      setLink(`${location.origin}/invite/${token}`);
    } catch (err) {
      toast(errorMessage(err));
    }
  };
  return (
    <Section title="Invite someone" text="They get an account of their own. You don’t see each other’s workouts.">
      {link ? (
        <Copy label="Invitation link" text="Send them this link. It makes one account." value={link} />
      ) : (
        <button type="button" class="btn small" onClick={() => void invite()}>
          Create an invitation
        </button>
      )}
    </Section>
  );
}

/** Tokens that let programs download the user's log. */
function Backups() {
  const { show, toast } = useApp();
  const { tokens, made, failure, create, remove } = useBackupTokens((err) => toast(errorMessage(err)));
  const confirm = (t: BackupToken) =>
    show(
      <Confirm
        question="Remove this backup token?"
        text="Whatever uses it can’t download your workouts anymore. Backups it already made stay."
        action="Remove token"
        onConfirm={() => remove(t)}
      />,
    );
  return (
    <Section title="Automatic backups" text="With a backup token, a program such as your home server can download everything you logged.">
      {failure && <p class="hint">{errorMessage(failure.err)}</p>}
      {tokens && tokens.length > 0 && (
        <ul class="rows" aria-label="Backup tokens">
          {tokens.map((t) => (
            <li key={t.id}>
              <span>
                Backup token
                <small>
                  Added {shortDate(t.createdAt)}, {t.usedAt ? `last used ${shortDate(t.usedAt)}` : "never used"}
                </small>
              </span>
              <button type="button" class="link" aria-label={`Remove the backup token from ${shortDate(t.createdAt)}`} onClick={() => confirm(t)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {made ? (
        <>
          <Copy label="Backup token" text="Copy the token now, as it’s only shown once. Whoever has it can download your workouts, but not change anything." value={made} />
          <Copy label="Address for backups" text="The program downloads from this address." value={`${location.origin}/api/backup`} />
        </>
      ) : (
        <button type="button" class="btn small" disabled={!tokens} onClick={create}>
          Create a backup token
        </button>
      )}
    </Section>
  );
}

/** The user's passkeys, and ways to add another. */
export function Passkeys() {
  const { show, toast } = useApp();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [error, setError] = useState<string>();
  const [link, setLink] = useState<string>();
  const load = () => api.passkeys().then(setPasskeys, (err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);

  const add = async () => {
    try {
      await createPasskey({});
      toast("Passkey added");
      await load();
    } catch (err) {
      toast(passkeyError(err));
    }
  };
  const makeLink = async () => {
    try {
      const { token } = await api.createPasskeyLink();
      setLink(`${location.origin}/passkey/${token}`);
    } catch (err) {
      toast(errorMessage(err));
    }
  };
  const remove = async (passkey: Passkey) => {
    try {
      await api.removePasskey(passkey.id);
      await load();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
  const confirm = (p: Passkey) =>
    show(
      <Confirm
        question={`Remove ${p.name}?`}
        text="Every device that signed in with this passkey is signed out, which may include this one."
        action="Remove passkey"
        onConfirm={() => void remove(p)}
      />,
    );
  return (
    <Screen title="Passkeys" back="/account">
      <p class="hint">A passkey lets you sign in with your face, finger or screen lock. Apple, Google and password managers usually copy it to your other devices.</p>
      {error && <p class="hint">{error}</p>}
      {passkeys?.length === 0 && <p class="empty">No passkeys yet</p>}
      <ul class="rows" aria-label="Passkeys">
        {passkeys?.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              <small>
                Added {shortDate(p.createdAt)}, last used {shortDate(p.usedAt)}
              </small>
            </span>
            <button type="button" class="link" aria-label={`Remove ${p.name}`} onClick={() => confirm(p)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {canUsePasskeys() && (
        <button type="button" class="btn small" disabled={!passkeys} onClick={() => void add()}>
          Add a passkey on this device
        </button>
      )}
      <button type="button" class="btn small" disabled={!passkeys} onClick={() => void makeLink()}>
        Sign in on another device
      </button>
      {link && <Copy label="Passkey link" text="Open this link on your other device within 10 minutes. It works once. Anyone who opens it gets into your account, so don’t share it." value={link} />}
    </Screen>
  );
}
