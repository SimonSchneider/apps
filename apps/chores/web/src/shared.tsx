import type { App } from "platform/app.ts";
import { english, englishAgents, englishFiles } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { dayAt } from "./days.ts";
import { copying } from "./files.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

const usual = english({
  name: "Chores",
  onlyHere: "Your lists are only on this device. With an account, they sync to your other devices, and you can share them.",
  saving: "“Save a file” under Account",
});

/** What the shared code says and looks like in this app. */
export const info: App = {
  id: "chores",
  name: "Chores",
  data,
  joined: (_, list) => `/lists/${list}`,
  files: { copying, texts: englishFiles("Chores", "list") },
  look: { ...usualLook, date: (ms) => dayAt(ms), Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    ...usual,
    account: { ...usual.account, agents: "Let one look after your chores" },
    agents: englishAgents({
      name: "Chores",
      text: "Let an assistant such as Claude say what’s due, tick off what you did, and add and change chores.",
      hint: "What it does shows up for everyone who shares the list. It can’t share, make or delete lists.",
      what: "your chores",
      can: "It can read all your lists, with who did what and when. In those you can edit, it can add, change, move and delete chores, and say that they’re done.",
    }),
  },
};
