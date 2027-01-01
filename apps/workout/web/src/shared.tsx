import type { App } from "platform/app.ts";
import { english } from "platform/english.tsx";
import { data } from "./data.ts";
import { shortDate } from "./ui/format.ts";
import { Copy, Screen, Section, Welcome } from "./ui/account.tsx";
import { ConfirmDialog } from "./ui/widgets.tsx";

const usual = english({
  name: "Workout",
  onlyHere: "Your workouts are only on this device. With an account they sync to your other devices, and stay if you lose this one.",
});

/** What the shared code says and looks like in this app. */
export const workout: App = {
  id: "workout",
  name: "Workout",
  data,
  files: "own",
  look: {
    date: shortDate,
    classes: { primary: "btn primary", other: "btn", link: "", main: "btn small", below: "btn small", plain: "btn small", row: "link", error: "problem" },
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
    account: { ...usual.account, status: { ...usual.account.status, signedOut: "Signed out. What you log stays on this device until you sign in." } },
    inviteToAccount: {
      title: "Invite someone",
      text: "They get an account of their own. You don’t see each other’s workouts.",
      create: "Create an invitation",
      link: { label: "Invitation link", text: "Send them this link. It makes one account." },
    },
  },
};
