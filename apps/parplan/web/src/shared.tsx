import type { App } from "platform/app.ts";
import { swedish, swedishAgents } from "platform/swedish.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { copying } from "./plan/transfer.ts";
import { Confirm, CopyLink, count, Screen, Welcome } from "./ui/widgets.tsx";

const usual = swedish({
  name: "Parplan",
  onlyHere: "Dina planer finns bara på den här enheten. Med ett konto synkas de till dina andra enheter, och du kan dela dem med andra.",
  saving: "”Spara en fil” under Konto",
  kind: () => "planen",
});

/** What the shared code says and looks like in this app. */
export const parplan: App = {
  id: "parplan",
  name: "Parplan",
  data,
  joined: (_, plan) => `/plans/${plan}`,
  files: {
    copying,
    all: "/plans",
    texts: {
      title: "Säkerhetskopia",
      text: "Spara alla planer som du ser här i en fil. När du läser in den blir de nya planer som är dina egna, och de som redan finns ändras inte.",
      save: "Spara en fil",
      saved: (file) => `Sparad som ${file}`,
      open: "Läs in en fil",
      notOurs: "Filen är ingen säkerhetskopia från Parplan, eller från en nyare version.",
      empty: "Det finns inga planer i filen.",
      opened: (plans) => (plans === 1 ? "Planen är inläst" : `${plans} planer är inlästa`),
      copyOf: (name) => `${name} (kopia)`,
    },
  },
  look: { ...usualLook, date: (ms) => new Date(ms).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" }), Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    ...usual,
    signIn: { ...usual.signIn, newHere: "Ny här? Be någon som använder den här servern om en inbjudan. Du kan också planera utan konto, på bara den här enheten." },
    backups: {
      ...usual.backups,
      text: "Med en kod för säkerhetskopior kan ett program, till exempel på din hemserver, ladda ner alla planer som du ser här.",
      made: { label: "Ny kod", text: "Kopiera koden nu, för den visas bara en gång. Den som har den kan ladda ner dina planer, men inte ändra något." },
      confirm: { ...usual.backups.confirm, text: "Det som använder den kan inte ladda ner dina planer längre. Kopior som redan finns blir kvar." },
    },
    account: {
      ...usual.account,
      agents: "Låt till exempel Claude läsa och ändra planer",
      leave: {
        ...usual.account.leave,
        text: (changes) => `${count(changes, "ändring", "ändringar")} på den här enheten har inte nått servern än och går ${changes === 1 ? "förlorad" : "förlorade"}.`,
      },
    },
    people: {
      ...usual.people!,
      subject: (plan) => `Planera ${plan} i Parplan`,
      local: { text: () => "Logga in för att bjuda in den andra föräldern. Ni ser och ändrar då samma plan, var och en på sina enheter.", signIn: "Logga in för att dela" },
      viewOnly: () => "Du kan se planen, men inte ändra den.",
    },
    deleteAccount: {
      ...usual.deleteAccount,
      text: "Det här tar bort ditt konto i Parplan och alla planer som bara du ser, från servern och från den här enheten. Det går inte att ångra, så använd ”Spara en fil” under Konto först om du vill behålla något.",
    },
    agents: swedishAgents({
      name: "Parplan",
      text: "Låt en assistent, till exempel Claude, svara på frågor om era planer och prova andra upplägg. Den räknar precis som Parplan.",
      hint: "Det den ändrar syns direkt för alla som är med i planen. Spara en fil först om den ska ändra mycket.",
      what: "dina planer",
      can: "Den kan läsa alla planer som du ser, även lönerna i dem, och ändra dem som du får ändra.",
    }),
  },
};
