// What people manage under their account, besides what's the app's own.
import { useEffect, useState } from "preact/hooks";
import { api, type BackupToken, type Passkey, type SignInOptions } from "../api.ts";
import { app } from "../app.ts";
import { errorMessage, passkeyError } from "../errors.ts";
import { canUsePasskeys, createPasskey } from "../passkeys.ts";
import { showToast } from "./toast.tsx";

const say = (text: string) => showToast({ text });

/** What this server has, once that's known. */
export function useOffered(): Partial<SignInOptions> {
  const [offered, setOffered] = useState<Partial<SignInOptions>>({});
  useEffect(() => void api.signInOptions().then(setOffered, () => {}), []);
  return offered;
}

/** Whether this server has passkeys, once that's known. */
export const usePasskeysOffered = (): boolean => useOffered().passkeys ?? false;

/** The user's passkeys, and ways to add another. */
export function Passkeys() {
  const { look, texts } = app;
  const { classes, date } = look;
  const t = texts.passkeys;
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [error, setError] = useState<string>();
  const [link, setLink] = useState<string>();
  const [removing, setRemoving] = useState<Passkey>();
  const load = () => api.passkeys().then(setPasskeys, (err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);

  const add = async () => {
    try {
      await createPasskey({}, app.name, t.unknown);
      say(t.added);
      await load();
    } catch (err) {
      say(passkeyError(err));
    }
  };
  const makeLink = () =>
    api.createPasskeyLink().then(
      ({ token }) => setLink(`${location.origin}/passkey/${token}`),
      (err) => say(errorMessage(err)),
    );
  const remove = (passkey: Passkey) => {
    setRemoving(undefined);
    void api.removePasskey(passkey.id).then(load, (err) => say(errorMessage(err)));
  };
  return (
    <look.Screen title={t.title} back="/account">
      <p class="hint lead">{t.text}</p>
      {error && <p class="hint">{error}</p>}
      {passkeys?.length === 0 && <p class="empty">{t.none}</p>}
      <ul class="rows" aria-label={t.title}>
        {passkeys?.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              <small>{t.dates(date(p.createdAt), date(p.usedAt))}</small>
            </span>
            <button type="button" class={classes.row} aria-label={t.removeLabel(p.name)} onClick={() => setRemoving(p)}>
              {t.remove}
            </button>
          </li>
        ))}
      </ul>
      {canUsePasskeys() && (
        <button type="button" class={classes.main} disabled={!passkeys} onClick={() => void add()}>
          {t.add}
        </button>
      )}
      <button type="button" class={classes.below} disabled={!passkeys} onClick={() => void makeLink()}>
        {t.otherDevice}
      </button>
      {link && <look.Copy {...t.link} what="link" value={link} />}
      {removing && <look.Confirm {...t.confirm} title={t.confirm.title(removing.name)} onClose={() => setRemoving(undefined)} onConfirm={() => remove(removing)} />}
    </look.Screen>
  );
}

/** Tokens that let programs download what the user can see. */
export function Backups() {
  const { look, texts } = app;
  const { classes, date } = look;
  const t = texts.backups;
  /** Missing until they're known. */
  const [tokens, setTokens] = useState<BackupToken[]>();
  /** The new one, which can't be shown again later. */
  const [made, setMade] = useState<string>();
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<BackupToken>();
  const load = () => api.backupTokens().then(setTokens, (err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);
  const change = (work: Promise<unknown>) => void work.then(load, (err) => say(errorMessage(err)));
  return (
    <look.Section title={t.title} text={t.text}>
      {error && <p class="hint">{error}</p>}
      {tokens && tokens.length > 0 && (
        <ul class="rows" aria-label={t.list}>
          {tokens.map((b) => (
            <li key={b.id}>
              <span>
                {t.token}
                <small>{t.dates(date(b.createdAt), b.usedAt ? date(b.usedAt) : undefined)}</small>
              </span>
              <button type="button" class={classes.row} aria-label={t.removeLabel(date(b.createdAt))} onClick={() => setRemoving(b)}>
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      {made ? (
        <>
          <look.Copy {...t.made} what="token" value={made} />
          <look.Copy {...t.address} what="address" value={`${location.origin}/api/backup`} />
        </>
      ) : (
        <button type="button" class={classes.plain} disabled={!tokens} onClick={() => change(api.createBackupToken().then(({ token }) => setMade(token)))}>
          {t.create}
        </button>
      )}
      {removing && (
        <look.Confirm
          {...t.confirm}
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            change(api.removeBackupToken(removing.id));
          }}
        />
      )}
    </look.Section>
  );
}
