// What the shared code says in an app that's in English. swedish.tsx has the
// same in Swedish. An app in another language has all of it in its shared.tsx,
// and one that wants something different says only that there.
import type { ComponentChildren } from "preact";
import type { FilesInApp, Texts } from "./app.ts";
import type { BannerTexts } from "./ui/banner.tsx";

/** "1 change", "2 changes". */
export const count = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

/** What's said once a file is saved on the device, as a download is easy to miss. */
export const savedAs = (file: string): string => `Saved as ${file}`;

export interface Words {
  /** What people call the app. */
  name: string;
  /** For people without an account: what it would do for them. */
  onlyHere: string;
  /** The app's own button that saves what people have as a file, and where it is: “Save a file” under Account. */
  saving: string;
  /** What people share and are invited to: "recipe book" for the type "book". */
  kind?: (type: string) => string;
}

export const english = ({ name, onlyHere, saving, kind = (type) => type }: Words): Texts => ({
  rejected: (n) => `${count(n, "change")} couldn’t be saved, probably because your access changed.`,
  saveFailed: "Couldn’t save changes. Check the free space on this device.",
  cantOpen: `${name} couldn’t open its data on this device. Check that your browser isn’t in private mode, then reload.`,
  errors: {
    signedOut: "Sign in again to do this.",
    forbidden: "Only owners can do this.",
    missing: "This no longer exists, or you no longer have access.",
    conflict: "There has to be at least one owner.",
    server: "Something went wrong on the server. Try again in a moment.",
    offline: "This needs a connection to the server. Try again when you’re online.",
  },
  passkeyErrors: {
    cancelled: "That was cancelled, or took too long. Try again.",
    exists: "This device already has a passkey for your account.",
    unsupported: "This device can’t make passkeys. Set up a screen lock first, or use your phone.",
    failed: "This browser couldn’t use a passkey. Try another one.",
  },
  signIn: {
    signIn: "Sign in",
    offline: `${name} can’t reach its server. You need a connection to sign in.`,
    retry: "Try again",
    unsupported: `This browser can’t use passkeys. Open ${name} in another one, or update this one.`,
    withPasskey: "Sign in with a passkey",
    anotherWay: "Sign in another way",
    first: "Create the first account. You can invite others after that.",
    setupCode: "Setup code, from the server’s settings",
    name: "Your name, as others see it",
    createAccount: "Create account",
    noPassword: "There’s no password. You sign in with your face, finger or screen lock.",
    createAndJoin: "Create account and join",
    haveAccount: "Already have an account?",
    newHere: "New here? Ask someone who uses this server for an invitation. You can also go on without an account, on just this device.",
  },
  invite: {
    title: "Invitation",
    usedUp: "This invitation was already used, or has expired. Ask for a new one.",
    to: (invite) => (
      <p>
        {invite.invitedBy} invited you to the {kind(invite.type)} <strong>{invite.name}</strong>.
      </p>
    ),
    join: (name) => `Join ${name}`,
  },
  link: {
    text: (name) => `Sign in to ${name}’s account on this device. It gets a passkey, so next time your face, finger or screen lock is enough.`,
    add: "Add passkey",
    usedUp: "This link was already used, or has expired. Make a new one.",
    unsupported: "This browser can’t use passkeys. Open the link in another one.",
    toApp: `Go to ${name}`,
  },
  passkeys: {
    title: "Passkeys",
    text: "A passkey lets you sign in with your face, finger or screen lock. Apple, Google and password managers usually copy it to your other devices.",
    none: "No passkeys yet",
    unknown: "Passkey",
    dates: (created, used) => `Added ${created}, last used ${used}`,
    remove: "Remove",
    removeLabel: (name) => `Remove ${name}`,
    add: "Add a passkey on this device",
    added: "Passkey added",
    otherDevice: "Sign in on another device",
    link: { label: "Passkey link", text: "Open this link on your other device within 10 minutes. It works once. Anyone who opens it gets into your account, so don’t share it." },
    confirm: { title: (name) => `Remove ${name}?`, text: "Every device that signed in with this passkey is signed out, which may include this one.", action: "Remove" },
  },
  backups: {
    title: "Automatic backups",
    text: "With a backup token, a program such as your home server can download everything you see here.",
    list: "Backup tokens",
    token: "Backup token",
    dates: (created, used) => `Added ${created}, ${used ? `last used ${used}` : "never used"}`,
    remove: "Remove",
    removeLabel: (created) => `Remove the backup token from ${created}`,
    create: "Create a backup token",
    made: { label: "Backup token", text: "Copy the token now, as it’s only shown once. Whoever has it can download your data, but not change anything." },
    address: { label: "Address for backups", text: "The program downloads from this address." },
    confirm: { title: "Remove this backup token?", text: "Whatever uses it can’t download your data anymore. Backups it already made stay.", action: "Remove" },
  },
  account: {
    title: "Account",
    onlyHere,
    signIn: "Sign in",
    sync: "Sync",
    status: { synced: "Everything is synced", syncing: "Syncing…", offline: "Offline", signedOut: "Signed out" },
    waiting: (changes) => `${count(changes, "change")} waiting`,
    language: "Language",
    passkeys: "Sign in on other devices, or remove one you lost",
    signOut: "Sign out",
    leave: {
      title: "Sign out now?",
      text: (changes, more) => {
        const waiting = [changes > 0 && count(changes, "change"), more].filter((part) => !!part) as string[];
        // "1 change hasn’t", "1 photo hasn’t", and "haven’t" for anything more.
        const one = waiting.length === 1 && waiting[0]!.startsWith("1 ");
        return `${waiting.join(" and ")} on this device ${one ? "hasn’t" : "haven’t"} reached the server yet, and will be lost.`;
      },
      sent: "Everything on this device has reached the server now.",
      action: "Sign out anyway",
      done: "You’re signed out",
    },
    signOutOthers: "Sign out other devices",
    others: {
      title: "Sign out all other devices?",
      text: (passkeys) => `This one stays signed in.${passkeys ? " If you lost a device, remove its passkey too." : ""}`,
      action: "Sign out others",
      done: "All other devices are signed out",
    },
  },
  people: {
    title: "People",
    you: (name) => `${name} (you)`,
    roles: { viewer: "Can only view", editor: "Can edit", owner: "Owner" },
    access: (name) => `Access for ${name}`,
    remove: "Remove",
    removing: { title: (name, from) => `Remove ${name} from ${from}?`, text: "They need a new invitation to come back.", action: "Remove" },
    invitation: (role) => `Unused invitation (${role.toLowerCase()})`,
    validUntil: (date) => `Valid until ${date}`,
    withdraw: "Withdraw",
    inviteAs: "Access for the invited",
    invite: "Invite someone",
    link: { label: "Invitation link", text: "Send this link to one person. It works once, for a week." },
    subject: (thing) => `Join ${thing} on ${name}`,
    local: { text: (type) => `Sign in to invite others. You then see and change the same ${kind(type)}, each on your own devices.`, signIn: "Sign in to share" },
    leave: (type) => `Leave the ${kind(type)}`,
    leaving: { title: (thing) => `Leave ${thing}?`, text: "You need a new invitation to come back.", action: "Leave" },
    onlyOwner: (type) => `You’re the only owner. To leave the ${kind(type)}, make someone else an owner first.`,
    viewOnly: (type) => `You can view this ${kind(type)}, but not change it.`,
  },
  deleteAccount: {
    title: "Delete account",
    text: `This deletes your account in ${name}, and everything there that only you can see, from the server and from this device. It can’t be undone, so use ${saving} first if you want to keep something.`,
    shared: "What you share stays with the others. You’re the only owner of these, so someone else becomes their owner:",
    takesOver: (thing, to) => `${thing}: ${to}`,
    signInAgain: "To be sure that it’s you, sign in again first.",
    signIn: "Sign in again",
    action: "Delete my account",
    confirm: { title: "Delete your account?", text: "This can’t be undone.", action: "Delete account" },
    done: "Your account is deleted",
  },
});

/** What the banner says about the app itself. An app that shows one of these things elsewhere leaves it out. */
export const englishBanner = (name: string): Required<BannerTexts> => ({
  // "The app", as there's no tab once it's installed.
  unsaved: "Changes aren’t saved. Keep the app open until they are.",
  retry: "Try again",
  outdated: `There’s a new version of ${name}.`,
  update: "Update",
  signedOut: { text: "You’re signed out. Changes stay on this device until you sign in.", signIn: "Sign in" },
  offline: (waiting) => (waiting === 0 ? "Offline. You can go on anyway." : `Offline. ${count(waiting, "change")} will sync once you’re online.`),
});

export interface AgentWords {
  /** What people call the app. */
  name: string;
  /** What an assistant is good for: "Let an assistant such as Claude …". */
  text: string;
  /** What to think of before one changes something. */
  hint: string;
  /** What someone allows. */
  can: ComponentChildren;
  /** What it works on: "your recipes". */
  what: string;
}

/** For an app that has tools for AI assistants. texts.account.agents says it in a few words. */
export const englishAgents = ({ name: app, text, hint, can, what }: AgentWords): NonNullable<Texts["agents"]> => ({
  title: "AI assistants",
  text,
  address: { label: "Address for assistants", text: "Add this address in the assistant, as a custom connector or MCP server. It then sends you back here to allow it." },
  hint,
  connected: "Connected assistants",
  dates: (created, used) => `Added ${created}, last used ${used}`,
  remove: "Remove",
  removeLabel: (name) => `Remove ${name}`,
  confirm: { title: (name) => `Remove ${name}?`, text: `It can’t read or change ${what} anymore. What it changed stays.`, action: "Remove" },
  connect: "Connect an assistant",
  asks: ({ name, user }) => (
    <>
      <strong>{name}</strong> wants to use {app} as {user}.
    </>
  ),
  can,
  where: ({ local, host }) => `${local ? "It’s a program on this computer." : `Your answer goes to ${host}.`} Only allow it if you just asked for this yourself. You can remove it under Account.`,
  allow: "Allow",
  deny: "Don’t allow",
  invalid: "This request isn’t valid. Try to connect again from the assistant.",
});

/** For an app where people share one kind of thing, such as a "list". */
export const englishFiles = (name: string, thing: string): FilesInApp["texts"] => ({
  title: "Files",
  text: `Save all ${thing}s that you see here in a file. Opening it adds them as new ${thing}s of your own, and what’s already here doesn’t change.`,
  save: "Save a file",
  saved: savedAs,
  open: "Open a file",
  notOurs: `That isn’t a file from ${name}, or it’s from a newer version.`,
  empty: `There are no ${thing}s in that file.`,
  opened: (things) => `${count(things, thing)} added`,
  copyOf: (original) => `${original} (copy)`,
});
