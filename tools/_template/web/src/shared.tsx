import type { App } from "platform/app.ts";
import { data } from "./data.ts";
import { copying } from "./files.ts";
import { Confirm, CopyLink, count, Screen, Welcome } from "./ui/widgets.tsx";

/** What the shared code says and looks like in this app. */
export const newapp: App = {
  id: "newapp",
  name: "New app",
  data,
  joined: (_, list) => `/lists/${list}`,
  files: {
    copying,
    texts: {
      title: "Files",
      text: "Save all lists that you see here in a file. Opening it adds them as new lists of your own, and what’s already here doesn’t change.",
      save: "Save a file",
      open: "Open a file",
      notOurs: "That isn’t a file from New app, or it’s from a newer version.",
      empty: "There are no lists in that file.",
      opened: (lists) => `${count(lists, "list")} added`,
      copyOf: (name) => `${name} (copy)`,
    },
  },
  look: {
    date: (ms) => new Date(ms).toLocaleDateString(),
    classes: { primary: "primary", other: "", link: "button", main: "primary wide", below: "wide below", plain: "wide", row: "", error: "error" },
    Welcome,
    Screen,
    Section: (props) => (
      <>
        <h2>{props.title}</h2>
        <p>{props.text}</p>
        {props.children}
      </>
    ),
    Confirm,
    Copy: CopyLink,
  },
  texts: {
    rejected: (n) => `${count(n, "change")} couldn’t be saved, probably because your access changed.`,
    saveFailed: "Couldn’t save changes. Check the free space on this device.",
    cantOpen: "New app couldn’t open its data on this device. Check that your browser isn’t in private mode, then reload.",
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
      offline: "New app can’t reach its server. You need a connection to sign in.",
      retry: "Try again",
      unsupported: "This browser can’t use passkeys. Open New app in another one, or update this one.",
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
          {invite.invitedBy} invited you to the list <strong>{invite.name}</strong>.
        </p>
      ),
      join: (name) => `Join ${name}`,
    },
    link: {
      text: (name) => `Sign in to ${name}’s account on this device. It gets a passkey, so next time your face, finger or screen lock is enough.`,
      add: "Add passkey",
      usedUp: "This link was already used, or has expired. Make a new one.",
      unsupported: "This browser can’t use passkeys. Open the link in another one.",
      toApp: "Go to New app",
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
  },
};
