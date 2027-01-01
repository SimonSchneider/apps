import type { App } from "platform/app.ts";
import { english, englishAgents } from "platform/english.tsx";
import { data } from "./data.ts";
import { shortDate } from "./ui/format.ts";
import { Copy, Screen, Section, Welcome } from "./ui/account.tsx";
import { ConfirmDialog } from "./ui/widgets.tsx";

const usual = english({
  name: "Workout",
  onlyHere: "Your workouts are only on this device. With an account they sync to your other devices, and stay if you lose this one.",
  saving: "“Export backup” under Account",
});

/** What the shared code says and looks like in this app. */
export const workout: App = {
  id: "workout",
  name: "Workout",
  data,
  files: "own",
  look: {
    date: shortDate,
    classes: { primary: "btn primary", other: "btn", link: "", main: "btn small", below: "btn small", plain: "btn small", row: "link", danger: "danger-text", signIn: "btn primary", last: "account-last", error: "problem" },
    Welcome,
    Screen,
    Section,
    Confirm: ConfirmDialog,
    Copy,
  },
  texts: {
    ...usual,
    signIn: { ...usual.signIn, name: "Your name", createAndJoin: "Create account", newHere: "New here? Ask someone who uses this server for an invitation. You can also log without an account, on just this device." },
    invite: { ...usual.invite, to: (invite) => `${invite.invitedBy} invited you to log your workouts here. Only you see them.` },
    account: { ...usual.account, agents: "Let one read and add workouts", status: { ...usual.account.status, signedOut: "Signed out. What you log stays on this device until you sign in." } },
    agents: englishAgents({
      name: "Workout",
      text: "Let an assistant such as Claude see how your training goes, add and correct workouts, and plan your routines.",
      hint: "What it changes can’t be undone here. Export a backup first if it’s going to change a lot.",
      what: "your workouts",
      can: "It can read everything you logged, and add, change and delete workouts and routines. A workout that’s going on it can only read.",
    }),
    inviteToAccount: {
      title: "Invite someone",
      text: "They get an account of their own. You don’t see each other’s workouts.",
      create: "Create an invitation",
      link: { label: "Invitation link", text: "Send them this link. It makes one account." },
    },
  },
};
