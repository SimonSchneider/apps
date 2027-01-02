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
  photos: {
    title: string;
    text: string;
    add: string;
    notPhoto: string;
    noRoom: string;
    /** What a photo is called that nobody said anything about, and the third of them. */
    untitled: string;
    numbered: (n: number) => string;
    caption: string;
    captionHint: string;
    notHere: string;
    delete: string;
    gone: string;
    account: {
      title: string;
      all: string;
      toSend: (n: number) => string;
      toFetch: (n: number) => string;
      /** What signing out would lose: "2 photos". */
      unsent: (n: number) => string;
    };
  };
  guides: {
    title: string;
    text: string;
    new: string;
    create: string;
    editing: string;
    occasion: string;
    occasionHint: string;
    /** Among the occasions to choose from: guides for any of them. */
    all: string;
    about: string;
    wholeProperty: string;
    delete: string;
    /** "6 steps". */
    steps: (n: number) => string;
    noSteps: string;
    nextStep: string;
    stepHint: string;
    /** "3 of 8 done". */
    done: (n: number, of: number) => string;
    allDone: string;
    startOver: string;
    startedOver: string;
    /** What the round button of a step is called: "Step 3 is done". */
    tick: (n: number) => string;
    editStep: (n: number) => string;
    editingStep: string;
    stepText: string;
    /** The thing or the place to open from a step. */
    leadsTo: string;
    nowhere: string;
    moveUp: string;
    moveDown: string;
    deleteStep: string;
    stepGone: string;
  };
  contacts: {
    title: string;
    text: string;
    new: string;
    create: string;
    editing: string;
    role: string;
    phone: string;
    email: string;
    about: string;
    call: (name: string) => string;
    delete: string;
  };
  guests: {
    title: string;
    text: string;
    /** In the settings of a property, the way to that screen. */
    open: string;
    code: {
      title: string;
      none: string;
      local: string;
      notOwner: string;
      create: string;
      label: string;
      text: string;
      print: string;
      look: string;
      turnOff: string;
      turningOff: { title: string; text: string; action: string };
      off: string;
    };
    /** On the paper with the code. */
    poster: { title: (property: string) => string; text: string };
    facts: { title: string; none: string; nothing: string; choose: string };
    contacts: { title: string; none: string; nothing: string; choose: string };
    done: string;
    /** What guests read themselves. */
    view: {
      title: (property: string) => string;
      text: string;
      empty: string;
      getting: string;
      gone: { title: string; text: string };
      offline: string;
      again: string;
    };
  };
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
