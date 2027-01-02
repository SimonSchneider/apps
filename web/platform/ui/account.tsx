// What people have under their account in every app, and the screens that it
// leads to. An app adds what's its own.
import type { ComponentChildren, VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, loginUrl, type BackupToken, type LeavingAccount, type Passkey, type SignInOptions, type User } from "../api.ts";
import { app } from "../app.ts";
import { errorMessage, passkeyError } from "../errors.ts";
import { changeLanguage } from "../language.ts";
import { canUsePasskeys, createPasskey } from "../passkeys.ts";
import type { Session } from "../session.ts";
import type { Store } from "../sync/store.ts";
import type { SyncStatus } from "../sync/syncer.ts";
import type { Uploads } from "../uploads/uploads.ts";
import { Agents, Connect } from "./agents.tsx";
import { Files } from "./files.tsx";
import { useChanges } from "./hooks.ts";
import { keep, kept, Link, match, navigate, usePath } from "./router.tsx";
import { Invite } from "./signin.tsx";
import { showToast } from "./toast.tsx";
import { openedFrom } from "platform/ui/router.tsx";

const say = (text: string) => showToast({ text });

/** What this server has, once that's known. */
function useOffered(): Partial<SignInOptions> {
  const [offered, setOffered] = useState<Partial<SignInOptions>>({});
  useEffect(() => void api.signInOptions().then(setOffered, () => {}), []);
  return offered;
}

const DELETE = "/account/delete";
const FROM_LINK = "from the link";

/**
 * The way to the account, for the top of every screen that has no tab or sidebar
 * with it. Back returns to the screen. The account's own screens don't show it.
 */
export function AccountLink(props: { class: string }) {
  const path = usePath();
  if (path === "/account" || path.startsWith("/account/")) return null;
  const open = (href: string) => {
    navigate(href);
    keep(FROM_LINK);
  };
  return (
    <Link href="/account" class={props.class} aria-label={app.texts.account.title} onFollow={open}>
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20.500c.5-4 3.5-6 7.5-6s7 2 7.5 6" />
      </svg>
    </Link>
  );
}

/** What's at an address that every app has, or undefined for the app's own. */
export function sharedScreen(path: string, { account, onJoined }: { account: VNode; onJoined: () => void }): VNode | undefined {
  if (path === "/account" || path === DELETE) return account;
  if (path === "/account/passkeys") return <Passkeys />;
  if (app.texts.agents && path === "/account/assistants") return <Agents />;
  if (app.texts.agents && path === "/connect") return <Connect />;
  const invite = app.joined && match("/invite/:token", path);
  return invite && <Invite token={invite["token"]!} onAccepted={onJoined} />;
}

export interface AccountProps {
  user: User | undefined;
  /** "local" is without an account. */
  status: SyncStatus | "local";
  store: Store;
  signOut: Session["signOut"];
  /** Where its back button goes if the app was opened here. null is for an app that has the account as one of its tabs, and only needs the button after an AccountLink. */
  back?: string | null;
  /** The app's own entries in the list, for people who are signed in. */
  rows?: ComponentChildren;
  /** What the app has for everyone, with or without an account. */
  children?: ComponentChildren;
  /** What else would be lost by signing out now, such as "2 photos". */
  waiting?: string | undefined;
  /** The photos and other files of an app that has them, which are saved in a file with everything else. */
  uploads?: Uploads | undefined;
}

/** Who is signed in, and everything that's about them. Without an account, what people can do without one. */
export function Account(props: AccountProps) {
  const { user, signOut } = props;
  return usePath() === DELETE && user ? <DeleteAccount user={user} signOut={signOut} /> : <Overview {...props} />;
}

function Overview({ user, status, signOut, back = "/", rows, children, waiting, uploads, ...props }: AccountProps) {
  const store = useChanges(props.store);
  const { look, texts } = app;
  const { classes } = look;
  const t = texts.account;
  const changes = store.unsyncedCount;
  const offered = useOffered();
  const [confirming, setConfirming] = useState<"leave" | "others">();
  // Nothing is above the account, as every screen leads here, so it returns to the one that did.
  const way = back !== null || kept() === FROM_LINK ? (openedFrom() ?? back ?? "/") : undefined;
  const screen = { title: t.title, ...(way && { back: way }) };
  const files = app.files !== "own" && <Files store={store} uploads={uploads} />;
  if (!user || status === "local") {
    return (
      <look.Screen {...screen}>
        <p class="lead">{t.onlyHere}</p>
        <a class={`${classes.link} ${classes.signIn}`.trim()} href={loginUrl("/")}>
          {t.signIn}
        </a>
        {children}
        <LanguageChoice />
        {files}
      </look.Screen>
    );
  }
  const leave = () => void signOut().catch((err) => say(errorMessage(err)));
  // What was waiting can arrive while the question is open, and then nothing is lost.
  const lost = changes > 0 || !!waiting;
  return (
    <look.Screen {...screen}>
      <ul class="rows">
        <li>
          <span>
            {user.name}
            {user.email && <small>{user.email}</small>}
          </span>
        </li>
        <li>
          <span>{t.sync}</span>
          <span class="hint">{changes > 0 ? t.waiting(changes) : t.status[status]}</span>
        </li>
        {rows}
        {offered.agents && texts.agents && <AccountRow href="/account/assistants" title={texts.agents.title} text={t.agents} />}
        {offered.passkeys && <AccountRow href="/account/passkeys" title={texts.passkeys.title} text={t.passkeys} />}
      </ul>
      {children}
      <LanguageChoice />
      {files}
      {status !== "signedOut" && (
        <>
          {offered.passkeys && texts.inviteToAccount && <InviteToAccount />}
          <Backups />
        </>
      )}
      <div class={classes.last}>
        <button type="button" class={classes.plain} onClick={() => (lost ? setConfirming("leave") : leave())}>
          {t.signOut}
        </button>
        {status !== "signedOut" && (
          <>
            <button type="button" class={classes.plain} onClick={() => setConfirming("others")}>
              {t.signOutOthers}
            </button>
            <Link href={DELETE} class={`${classes.link} ${classes.plain} ${classes.danger}`.trim()}>
              {texts.deleteAccount.title}
            </Link>
          </>
        )}
      </div>
      {confirming === "others" && (
        <look.Confirm
          title={t.others.title}
          text={t.others.text(!!offered.passkeys)}
          action={t.others.action}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => {
            setConfirming(undefined);
            void api.signOutOthers().then(() => say(t.others.done), (err) => say(errorMessage(err)));
          }}
        />
      )}
      {confirming === "leave" && (
        <look.Confirm
          title={t.leave.title}
          text={lost ? t.leave.text(changes, waiting) : t.leave.sent}
          action={lost ? t.leave.action : t.signOut}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => {
            setConfirming(undefined);
            leave();
          }}
        />
      )}
    </look.Screen>
  );
}

/** What deleting the account does, and the way to do it. It takes signing in first, unless that was just now. */
function DeleteAccount({ user, signOut }: { user: User; signOut: Session["signOut"] }) {
  const { look, texts } = app;
  const { classes } = look;
  const t = texts.deleteAccount;
  const [leaving, setLeaving] = useState<LeavingAccount>();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => api.account().then(setLeaving, (err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);
  const remove = () => {
    setConfirming(false);
    setBusy(true);
    signOut(() => api.deleteAccount(user.id), t.done).catch((err) => {
      say(errorMessage(err));
      setBusy(false);
      void load(); // signing in may be too long ago by now
    });
  };
  return (
    <look.Screen title={t.title} back="/account">
      <p>{t.text}</p>
      {error && <p class={classes.error}>{error}</p>}
      {leaving && leaving.handovers.length > 0 && (
        <>
          <p>{t.shared}</p>
          <ul class="rows">
            {leaving.handovers.map(({ name, to }, i) => (
              <li key={i}>{t.takesOver(name, to)}</li>
            ))}
          </ul>
        </>
      )}
      {leaving && !leaving.recent && (
        <>
          <p>{t.signInAgain}</p>
          <a class={`${classes.link} ${classes.main}`.trim()} href={loginUrl(DELETE)}>
            {t.signIn}
          </a>
        </>
      )}
      {leaving?.recent && (
        <button type="button" class={`${classes.below} ${classes.danger}`} disabled={busy} onClick={() => setConfirming(true)}>
          {t.action}
        </button>
      )}
      {confirming && <look.Confirm {...t.confirm} onClose={() => setConfirming(false)} onConfirm={remove} />}
    </look.Screen>
  );
}

/** Which language the app is in on this device, in an app that has more than one. Choosing another starts it again. */
function LanguageChoice() {
  const { id, languages, texts } = app;
  if (!languages || languages.all.length < 2) return null;
  return (
    <label class="field">
      <span>{texts.account.language}</span>
      <select value={languages.current} onChange={(e) => changeLanguage(id, e.currentTarget.value)}>
        {languages.all.map((language) => (
          <option key={language.id} value={language.id} lang={language.id}>
            {language.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** An entry in the list that leads to a screen of its own, or does something. */
export function AccountRow(props: { title: string; text?: string | undefined } & ({ href: string } | { onClick: () => void })) {
  const inside = (
    <>
      <span>
        {props.title}
        {props.text && <small>{props.text}</small>}
      </span>
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 5l7 7-7 7" />
      </svg>
    </>
  );
  return (
    <li>
      {"href" in props ? (
        <Link href={props.href} class="row-link">
          {inside}
        </Link>
      ) : (
        <button type="button" class="row-link" onClick={props.onClick}>
          {inside}
        </button>
      )}
    </li>
  );
}

function InviteToAccount() {
  const { look, texts } = app;
  const t = texts.inviteToAccount!;
  const [link, setLink] = useState<string>();
  const invite = () => api.createAccountInvite().then(({ token }) => setLink(`${location.origin}/invite/${token}`), (err) => say(errorMessage(err)));
  return (
    <look.Section title={t.title} text={t.text}>
      {link ? (
        <look.Copy {...t.link} what="link" value={link} />
      ) : (
        <button type="button" class={look.classes.plain} onClick={() => void invite()}>
          {t.create}
        </button>
      )}
    </look.Section>
  );
}

/** The user's passkeys, and ways to add another. */
function Passkeys() {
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
  // Without the list there's nothing to do here: the server has no passkeys, or can't be reached.
  if (error && !passkeys) {
    return (
      <look.Screen title={t.title} back="/account">
        <p class="empty">{error}</p>
      </look.Screen>
    );
  }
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
function Backups() {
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
