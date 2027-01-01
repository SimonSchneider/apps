import type { App } from "platform/app.ts";
import { english } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

/** What the shared code says and looks like in this app. */
export const info: App = {
  id: "pefi",
  name: "Pefi",
  data,
  // The economy may not be on the device yet when the invitation is accepted.
  joined: (_, economy) => `/open/${economy}`,
  files: "own",
  look: { ...usualLook, Welcome, Screen, Confirm, Copy: CopyLink },
  texts: english({
    name: "Pefi",
    onlyHere: "Your economy is only on this device. With an account, it syncs to your other devices, and you can share it.",
  }),
};
