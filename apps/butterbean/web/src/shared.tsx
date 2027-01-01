import type { App } from "platform/app.ts";
import { english } from "platform/english.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { openPlan } from "./plan.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";

const usual = english({
  name: "Butterbean",
  onlyHere: "", // it always takes an account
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
  look: { ...usualLook, Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    ...usual,
    signIn: { ...usual.signIn, newHere: "New here? Ask someone who uses this Butterbean for an invitation." },
    account: { ...usual.account, agents: "Let one tidy up your recipes" },
    agents: {
      title: "AI assistants",
      text: "Let an assistant such as Claude tidy up your recipes: correct them, tag them, and write down how to prepare each ingredient.",
      address: { label: "Address for assistants", text: "Add this address in the assistant, as a custom connector or MCP server. It then sends you back here to allow it." },
      hint: "What it changes can’t be undone here. Make an export first if it’s going through many recipes.",
      connected: "Connected assistants",
      dates: (created, used) => `Added ${created}, last used ${used}`,
      remove: "Remove",
      removeLabel: (name) => `Remove ${name}`,
      confirm: { title: (name) => `Remove ${name}?`, text: "It can’t read or change your recipes anymore. What it changed stays.", action: "Remove" },
      connect: "Connect an assistant",
      asks: ({ name, user }) => (
        <>
          <strong>{name}</strong> wants to use Butterbean as {user}.
        </>
      ),
      can: (
        <>
          <p>It can read your recipes and change any you can edit, including recipes in shared books.</p>
          <p>It can see the names and IDs of households you can edit, custom category names from your lists and ingredient category choices. It can change those choices for the whole household.</p>
        </>
      ),
      where: ({ local, host }) => `${local ? "It’s a program on this computer." : `Your answer goes to ${host}.`} Only allow it if you just asked for this yourself. You can remove it under Account.`,
      allow: "Allow",
      deny: "Don’t allow",
      invalid: "This request isn’t valid. Try to connect again from the assistant.",
    },
  },
};
