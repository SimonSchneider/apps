// What the app's own screens say. words/en.ts and words/sv.ts have it in each
// language, and the type check fails if one of them misses something.
import type { FilesInApp } from "platform/app.ts";
import type { Kind } from "./places.ts";

export type LanguageId = "en" | "sv";

export interface Words {
  /** For dates and for the order of names. */
  locale: string;
  back: string;
  close: string;
  cancel: string;
  save: string;
  add: string;
  undo: string;
  name: string;
  signIn: string;
  /** "Milk is gone", with a way to undo it. */
  gone: (name: string) => string;
  copy: Record<"link" | "token" | "address", { button: string; done: string; failed: string }>;
  welcome: { text: string; without: string };
  files: FilesInApp["texts"];

  properties: {
    title: string;
    empty: string;
    getting: string;
    new: string;
    create: string;
    /** "3 places", "12 things". */
    places: (n: number) => string;
    things: (n: number) => string;
  };
  property: {
    settings: string;
    all: string;
    places: string;
    noPlaces: string;
    newPlace: string;
    unplaced: string;
    nameOf: string;
    delete: string;
    deleting: { title: (name: string) => string; local: string; shared: string; action: string };
  };
  place: {
    kind: string;
    kinds: Record<Kind, string>;
    inside: string;
    /** In the list of where something can be: in no place. */
    nowhere: string;
    placesHere: string;
    newHere: string;
    create: string;
    things: string;
    noThings: string;
    newThing: string;
    editing: string;
    delete: string;
    /** What goes with it: "with 2 places and 5 things in it". */
    deleted: (name: string, places: number, things: number) => string;
  };
  thing: {
    create: string;
    editing: string;
    make: string;
    model: string;
    serial: string;
    bought: string;
    warrantyUntil: string;
    place: string;
    delete: string;
  };
  facts: {
    title: string;
    text: string;
    label: string;
    value: string;
    labelHint: string;
    valueHint: string;
    deleteLabel: (label: string) => string;
  };
  note: { title: string; hint: string };
  missing: { title: string; page: string; looking: string; gone: string };
  viewOnly: string;
}

export let words: Words;

/** Before anything is shown. */
export function say(all: Words): void {
  words = all;
}

/** "14 Feb 2026" for "2026-02-14", and "" for no day. */
export function day(text: string): string {
  const [y, m, d] = text.split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(y, m - 1, d).toLocaleDateString(words.locale, { day: "numeric", month: "short", year: "numeric" });
}
