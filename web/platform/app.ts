// What the shared code has to be told about an app: what to say and how to look.
// Each app has a shared.tsx with all of this, and calls describe with it before
// anything else. english.tsx and ui/look.tsx have what most apps have in common.
import type { ComponentChildren, FunctionComponent } from "preact";
import type { AgentRequest, InvitePreview } from "./api.ts";
import type { Language } from "./language.ts";
import type { AppData } from "./schema.ts";
import type { Role } from "./sync/protocol.ts";
import type { Copying } from "./transfer.ts";

export interface App {
  /** The app's folder. What the browser stores for it starts with this. */
  id: string;
  /** What people call it. */
  name: string;
  data: AppData;
  texts: Texts;
  /** For an app in more than one language: all of them, and the one that texts and everything else is in now. language.ts says which that is. */
  languages?: { all: readonly Language[]; current: string };
  look: Look;
  /** Where to go after joining something, in an app where people share things. */
  joined?: (type: string, scope: string) => string;
  /**
   * How people save what they have as a file, and open one. "own" is for an app
   * with its own screens for that. tests/app checks that it works, either way.
   */
  files: FilesInApp | "own";
}

export interface FilesInApp {
  copying: Copying;
  /** Where everything that can be shared is listed, if that's not the start page. */
  all?: string;
  texts: {
    title: string;
    text: string;
    save: string;
    /** Once it's saved, under this name. */
    saved: (file: string) => string;
    open: string;
    /** It's from another app, or a newer version. */
    notOurs: string;
    empty: string;
    opened: (copies: number) => string;
    /** The name of something that's still here under its own. */
    copyOf: (name: string) => string;
    /** In an app with photos: said after `saved` when some of them couldn't be had, and when there's no room on the device for those of a file. */
    withoutUploads?: (missing: number) => string;
    noRoom?: string;
  };
}

export let app: App;

export function describe(info: App): void {
  app = info;
}

export interface Look {
  /** The day of a moment, written as the app writes its dates, so that nobody can take the day for the month. */
  date: (ms: number) => string;
  classes: {
    /** Buttons for signing in: the one to use, and the others. */
    primary: string;
    other: string;
    /** For links that look like a button, next to one of the above. */
    link: string;
    /** Buttons on the account's screens: the main one, one below another, any other, and those in a list. */
    main: string;
    below: string;
    plain: string;
    row: string;
    /** Added to one of those four, for what deletes the account. It looks like the app's other buttons that delete. */
    danger: string;
    /** The link to signing in, for someone without an account. */
    signIn: string;
    /** What holds the last buttons of the account, for signing out and deleting it, apart from what's above. */
    last: string;
    error: string;
  };
  /** What's shown to people who aren't signed in. Without a text, it says what an account is for. */
  Welcome: FunctionComponent<{ text?: ComponentChildren; children: ComponentChildren }>;
  /**
   * back is the address of the place above the screen, for a BackLink: it
   * leads to where the user came from, and there only if the app was opened
   * here. Besides, every screen has an AccountLink.
   */
  Screen: FunctionComponent<{ title: string; back?: string; children: ComponentChildren }>;
  Section: FunctionComponent<{ title: string; text: string; children: ComponentChildren }>;
  /** A dialog that asks before something that can't be undone. */
  Confirm: FunctionComponent<{ title: string; text: string; action: string; onConfirm: () => void; onClose: () => void }>;
  /** Something to copy and pass on. */
  Copy: FunctionComponent<{ label: string; text: string; value: string; what: "link" | "token" | "address" }>;
}

interface ToConfirm {
  text: string;
  action: string;
}

interface ToCopy {
  label: string;
  text: string;
}

export interface Texts {
  /** When the server refused edits, and when the device couldn't save them. */
  rejected: (edits: number) => string;
  saveFailed: string;
  /** When the app can't even start. */
  cantOpen: string;

  /** Why the server said no, by its status, and why there was no answer. */
  errors: { signedOut: string; forbidden: string; missing: string; conflict: string; server: string; offline: string };
  /** Why a passkey didn't work. */
  passkeyErrors: { cancelled: string; exists: string; unsupported: string; failed: string };

  signIn: {
    signIn: string;
    offline: string;
    retry: string;
    /** The browser has no passkeys. */
    unsupported: string;
    withPasskey: string;
    anotherWay: string;
    /** For the first account there is. */
    first: string;
    setupCode: string;
    name: string;
    createAccount: string;
    noPassword: string;
    /** For someone with an invitation. */
    createAndJoin: string;
    haveAccount: string;
    newHere: string;
  };

  invite: {
    title: string;
    usedUp: string;
    to: (invite: InvitePreview) => ComponentChildren;
    join: (name: string) => string;
  };

  /** A link that adds a passkey to an account. */
  link: { text: (name: string) => string; add: string; usedUp: string; unsupported: string; toApp: string };

  passkeys: {
    title: string;
    text: string;
    none: string;
    /** What to call a device that we don't know. */
    unknown: string;
    dates: (created: string, used: string) => string;
    remove: string;
    removeLabel: (name: string) => string;
    add: string;
    added: string;
    otherDevice: string;
    link: ToCopy;
    confirm: ToConfirm & { title: (name: string) => string };
  };

  /** The screen with what's under an account. */
  account: {
    title: string;
    /** For people without an account: that everything is only on this device, and what an account does. */
    onlyHere: string;
    signIn: string;
    sync: string;
    status: { synced: string; syncing: string; offline: string; signedOut: string };
    waiting: (changes: number) => string;
    /** What the choice of a language is called, in an app that has more than one. */
    language?: string;
    /** What one can do about passkeys. */
    passkeys: string;
    /** And about AI assistants, in an app that has tools for them. */
    agents?: string;
    signOut: string;
    /** Before signing out loses something: changes, and what else the app says is waiting. sent is the text once all of it has arrived while the question is open, and done is said on the start screen afterwards. */
    leave: { title: string; text: (changes: number, more?: string) => string; sent: string; action: string; done: string };
    signOutOthers: string;
    /** The text says what to do about a lost device as well, where people sign in with passkeys. */
    others: { title: string; text: (passkeys: boolean) => string; action: string; done: string };
  };

  /** The screen for deleting one's account. */
  deleteAccount: {
    title: string;
    /** What happens, that it can't be undone, and which button of the app saves a file first. */
    text: string;
    /** Before what others take over, and each of those. */
    shared: string;
    takesOver: (name: string, to: string) => string;
    /** For someone who didn't sign in just now. */
    signInAgain: string;
    signIn: string;
    action: string;
    confirm: ToConfirm & { title: string };
    /** Said on the start screen afterwards. */
    done: string;
  };

  /**
   * Who takes part in something that people share, in an app where they do: its
   * members, its invitations, and leaving it. type is what it is, such as "list".
   */
  people?: {
    title: string;
    /** The user's own name in the list: "Anna (you)". */
    you: (name: string) => string;
    roles: Record<Role, string>;
    /** What the menu with a member's role is for. */
    access: (name: string) => string;
    /** In that menu, and the question that it leads to. */
    remove: string;
    removing: ToConfirm & { title: (name: string, from: string) => string };
    /** An invitation that nobody used yet, with its role, and how long it works. */
    invitation: (role: string) => string;
    validUntil: (date: string) => string;
    withdraw: string;
    /** What the menu next to the button for inviting is for. */
    inviteAs: string;
    invite: string;
    link: ToCopy;
    /** What the phone's own way to send the link calls it. */
    subject: (name: string) => string;
    /** Without an account: what one would do here, and the way to it. */
    local: { text: (type: string) => string; signIn: string };
    leave: (type: string) => string;
    leaving: ToConfirm & { title: (name: string) => string };
    /** In place of leaving, for the only owner: what to do first. */
    onlyOwner: (type: string) => string;
    /** For someone who may look and nothing else. The app says it where they'll see it. */
    viewOnly: (type: string) => string;
  };

  /** Inviting someone to an account and nothing else, in an app where people share nothing. */
  inviteToAccount?: { title: string; text: string; create: string; link: ToCopy };

  /** Tokens that let programs download what the user can see. */
  backups: {
    title: string;
    text: string;
    list: string;
    token: string;
    dates: (created: string, used: string | undefined) => string;
    remove: string;
    removeLabel: (created: string) => string;
    create: string;
    made: ToCopy;
    address: ToCopy;
    confirm: ToConfirm & { title: string };
  };

  /** AI assistants that can use the app for the user, in apps that have tools for them. */
  agents?: {
    title: string;
    text: string;
    address: ToCopy;
    hint: string;
    connected: string;
    dates: (created: string, used: string) => string;
    remove: string;
    removeLabel: (name: string) => string;
    confirm: ToConfirm & { title: (name: string) => string };
    /** The screen where an assistant asks for access. */
    connect: string;
    /** who wants to do what. The second says what that means. */
    asks: (request: AgentRequest) => ComponentChildren;
    can: ComponentChildren;
    /** Where the answer goes, and to only allow what one asked for. */
    where: (request: AgentRequest) => string;
    allow: string;
    deny: string;
    invalid: string;
  };
}
