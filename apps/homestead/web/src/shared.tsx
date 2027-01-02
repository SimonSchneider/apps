import type { App } from "platform/app.ts";
import { english } from "platform/english.tsx";
import { ENGLISH, SWEDISH } from "platform/language.ts";
import { swedish } from "platform/swedish.tsx";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { copying } from "./files.ts";
import { Confirm, CopyLink, Screen, Welcome } from "./ui/widgets.tsx";
import { words, type LanguageId } from "./words.ts";

const texts = {
  en: () =>
    english({
      name: "Homestead",
      onlyHere: "Your properties are only on this device. With an account, they sync to your other devices, and you can share them.",
      saving: "“Save a file” under Account",
      kind: () => "property",
    }),
  sv: () =>
    swedish({
      name: "Homestead",
      onlyHere: "Dina fastigheter finns bara på den här enheten. Med ett konto synkas de till dina andra enheter, och du kan dela dem med andra.",
      saving: "”Spara en fil” under Konto",
      kind: () => "fastigheten",
    }),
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
