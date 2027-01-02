import type { App } from "platform/app.ts";
import { english, englishAgents } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { formatDay, openPlan, toDay } from "./plan.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

const usual = english({
  name: "Butterbean",
  onlyHere: "", // it always takes an account
  saving: "“Export” under “Export and import”",
  kind: (type) => ({ book: "recipe book", plan: "meal plan" })[type] ?? type,
});

/** What the shared code says and looks like in this app. */
export const butterbean: App = {
  id: "butterbean",
  name: "Butterbean",
  data,
  joined(type, scope) {
    if (type === "plan") openPlan(scope);
    return { list: `/lists/${scope}`, book: `/books/${scope}`, plan: "/plan" }[type] ?? "/households";
  },
  files: "own",
  look: { ...usualLook, date: (ms) => formatDay(toDay(new Date(ms)), "short"), Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    ...usual,
    signIn: { ...usual.signIn, newHere: "New here? Ask someone who uses this Butterbean for an invitation." },
    account: { ...usual.account, agents: "Let one work on your recipes" },
    agents: englishAgents({
      name: "Butterbean",
      text: "Let an assistant such as Claude work on your recipes: add them with a picture, correct and tag them, write down how to prepare each ingredient, and put them in the queue.",
      hint: "What it changes can’t be undone here. Make an export first if it’s going through many recipes.",
      what: "your recipes",
      can: (
        <>
          <p>It can read your recipes and change any you can edit, including recipes in shared books.</p>
          <p>It can see the names and IDs of households you can edit, custom category names from your lists and ingredient category choices. It can change those choices for the whole household.</p>
        </>
      ),
    }),
  },
};
