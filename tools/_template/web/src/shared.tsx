import type { App } from "platform/app.ts";
import { english, englishFiles } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { copying } from "./files.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

/** What the shared code says and looks like in this app. */
export const newapp: App = {
  id: "newapp",
  name: "New app",
  data,
  joined: (_, list) => `/lists/${list}`,
  files: { copying, texts: englishFiles("New app", "list") },
  look: { ...usualLook, Welcome, Screen, Confirm, Copy: CopyLink },
  texts: english({
    name: "New app",
    onlyHere: "Your lists are only on this device. With an account, they sync to your other devices, and you can share them.",
    saving: "“Save a file” under Account",
  }),
};
