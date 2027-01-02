import type { App } from "platform/app.ts";
import { english, englishAgents } from "platform/english.tsx";
import { ENGLISH, SWEDISH } from "platform/language.ts";
import { swedish, swedishAgents } from "platform/swedish.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { copying } from "./files.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";
import { words, type LanguageId } from "./words.ts";

const texts = {
  en() {
    const usual = english({
      name: "Homestead",
      onlyHere: "Your properties are only on this device. With an account, they sync to your other devices, and you can share them.",
      saving: "“Save a file” under Account",
      kind: () => "property",
    });
    return {
      ...usual,
      account: { ...usual.account, agents: "Let one fill in your property" },
      agents: englishAgents({
        name: "Homestead",
        text: "Let an assistant such as Claude fill in your property from what you tell it, draw its map and floor plans, and answer questions about what’s there.",
        hint: "What it does shows up for everyone who shares the property, and it can’t undo it. Save a file first if it’s going to change a lot.",
        what: "your properties",
        can: "It can read all your properties, with their things, notes, contacts, guides, maps, floor plans, tasks, the log with its costs, and what guests report. In those you can edit, it can add, change and delete all of that. It can also add new properties.",
      }),
    };
  },
  sv() {
    const usual = swedish({
      name: "Homestead",
      onlyHere: "Dina fastigheter finns bara på den här enheten. Med ett konto synkas de till dina andra enheter, och du kan dela dem med andra.",
      saving: "”Spara en fil” under Konto",
      kind: () => "fastigheten",
    });
    return {
      ...usual,
      account: { ...usual.account, agents: "Låt en assistent fylla i din fastighet" },
      agents: swedishAgents({
        name: "Homestead",
        text: "Låt en assistent, till exempel Claude, fylla i din fastighet utifrån det du berättar, rita kartan och planritningarna, och svara på frågor om vad som finns där.",
        hint: "Det den gör syns direkt för alla som är med i fastigheten, och den kan inte ångra det. Spara en fil först om den ska ändra mycket.",
        what: "dina fastigheter",
        can: "Den kan läsa alla dina fastigheter, med saker, anteckningar, kontakter, guider, kartor, planritningar, uppgifter, loggen med sina kostnader och det som gäster rapporterar. I dem som du får ändra kan den lägga till, ändra och ta bort allt det. Den kan också lägga till nya fastigheter.",
      }),
    };
  },
};

/** What the shared code says and looks like in this app, in one of its languages. Call say first. */
export const info = (language: LanguageId): App => ({
  id: "homestead",
  name: "Homestead",
  data,
  joined: (_, property) => `/p/${property}`,
  files: { copying, all: "/properties", texts: words.files },
  languages: { all: [ENGLISH, SWEDISH], current: language },
  look: { ...usualLook, date: (ms) => new Date(ms).toLocaleDateString(words.locale, { day: "numeric", month: "short", year: "numeric" }), Welcome, Screen, Confirm, Copy: CopyLink },
  texts: texts[language](),
});
