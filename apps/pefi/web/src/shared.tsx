import type { App } from "platform/app.ts";
import { english, englishAgents } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

const usual = english({
  name: "Pefi",
  onlyHere: "Your economy is only on this device. With an account, it syncs to your other devices, and you can share it.",
  saving: "“Save as a file” under More",
});

/** What the shared code says and looks like in this app. */
export const info: App = {
  id: "pefi",
  name: "Pefi",
  data,
  // The economy may not be on the device yet when the invitation is accepted.
  joined: (_, economy) => `/open/${economy}`,
  files: "own",
  look: { ...usualLook, Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    ...usual,
    account: { ...usual.account, agents: "Let one read your economy and record balances" },
    agents: englishAgents({
      name: "Pefi",
      text: "Let an assistant such as Claude answer questions about your economy, work out forecasts, and record what your accounts hold.",
      hint: "What it reads, your balances and salaries included, goes to whoever runs the assistant.",
      what: "your economy",
      can: "It can read everything in every economy that you can see: accounts, balances, salaries, bills and plans. In those you can edit, it can record balances. It can’t change anything else.",
    }),
  },
};
