// What the app's own screens say. words/en.ts and words/sv.ts have it in each
// language, and the type check fails if one of them misses something.
import type { FilesInApp } from "platform/app.ts";
import type { Kind } from "./places.ts";
import type { Unit } from "./say.ts";
import type { GroundKind, OpeningKind, Paint, Roof, RoofPaint, Wall } from "./shapes.ts";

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
      /** What signing out would lose: "2 files", which are photos and manuals. */
      unsent: (n: number) => string;
    };
  };
  search: {
    title: string;
    /** What the field says it's for, with the property's name. */
    label: (property: string) => string;
    hint: string;
    nothing: string;
    page: (n: number) => string;
    morePages: (n: number) => string;
    /** Under a kind that has more than are shown. */
    more: (n: number) => string;
    /** While the text of manuals is being read, for the first search after they were added. */
    reading: (n: number) => string;
  };
  manuals: {
    title: string;
    text: string;
    add: string;
    /** What a manual is called that has no name. */
    untitled: string;
    notPdf: string;
    tooLarge: string;
    noRoom: string;
    opening: string;
    notHere: string;
    failed: string;
    pageFailed: string;
    /** "Page 12 of 96", for where someone is in it. */
    page: (n: number, of: number) => string;
    /** What a page is called: "Page 12". */
    pageNumber: (n: number) => string;
    editing: string;
    copy: string;
    delete: string;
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
    guests: string;
    delete: string;
    /** "6 steps", for the boxes that a guide has to tick. */
    steps: (n: number) => string;
    /** In a guide that says nothing yet, for those who can write it. */
    noSteps: string;
    /** And for those who can't. */
    empty: string;
    nextStep: string;
    stepHint: string;
    /** "3 of 8 done". */
    done: (n: number, of: number) => string;
    allDone: string;
    /** What finishing a guide says, and the button for it if that wasn't written by itself. */
    logged: (name: string) => string;
    log: string;
    startOver: string;
    startedOver: string;
    /** What the round button of a box is called: "Step 3 is done". */
    tick: (n: number) => string;
    /** Opens the text to change it. */
    write: string;
    writing: {
      /** What the field is called. */
      text: string;
      hint: string;
      /** Under the field: how it's written. */
      help: string;
      /** What the buttons above the field are called, together and each. */
      tools: string;
      heading: string;
      bold: string;
      list: string;
      boxes: string;
      link: string;
      photo: string;
      /** Over everything that a text can link to. */
      linkTo: string;
      search: string;
      nothing: string;
      noRoom: string;
    };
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
    guides: { title: string; none: string; nothing: string; choose: string };
    facts: { title: string; none: string; nothing: string; choose: string };
    contacts: { title: string; none: string; nothing: string; choose: string };
    done: string;
    /** What guests reported, for those who take care of it. */
    reports: { title: string; done: string; doneLabel: (text: string) => string; gone: string };
    /** What guests read themselves. */
    view: {
      title: (property: string) => string;
      text: string;
      empty: string;
      getting: string;
      gone: { title: string; text: string };
      offline: string;
      again: string;
      report: { open: string; text: string; hint: string; from: string; note: string; send: string; sent: string; failed: string; tooMany: string };
    };
  };
  /** As in "due today" and "12 days late". */
  days: { today: string; tomorrow: string; yesterday: string; late: (n: number) => string };
  upkeep: {
    title: string;
    text: string;
    /** The tab with what's left to do, next to the log. */
    due: string;
    late: string;
    /** What's due after this month. */
    later: string;
    nothing: string;
    doneToday: string;
    /** The year at a glance: its buttons, and what the two marks mean. */
    yearBefore: string;
    yearAfter: string;
    marks: { done: string; expected: string };
    /** "7 to do · 3 done", for a month or for the year. */
    counts: (expected: number, done: number) => string;
    nothingIn: string;
    everything: string;
    /** For the whole property: "2 late", "3 more this month". */
    countLate: (n: number) => string;
    countMonth: (n: number) => string;
    new: string;
    create: string;
    editing: string;
    nameHint: string;
    repeat: string;
    /** After it was last done, on certain days, or once. */
    kinds: { after: string; on: string; once: string };
    between: string;
    unit: string;
    units: Record<Unit, string>;
    pattern: string;
    patterns: { week: string; month: string; year: string };
    weekdays: string;
    monthday: string;
    monthdayHint: string;
    yearday: string;
    first: string;
    firstHint: string;
    once: string;
    /** "Every 3 months", "Every Monday and Thursday", "On day 15 of every month", "Every year on 1 October". */
    repeats: { every: (n: number, unit: Unit) => string; weekly: (days: string) => string; monthly: (day: string) => string; yearly: (date: string) => string; once: string };
    dueOn: (day: string) => string;
    wasDue: (day: string) => string;
    finished: string;
    /** What the round button is called: "Done: Sweep the chimney". */
    tick: (name: string) => string;
    done: string;
    doneEarlier: string;
    move: string;
    doneWhen: (name: string) => string;
    moveTo: (name: string) => string;
    otherDay: string;
    didIt: (name: string, next: string | undefined) => string;
    notDone: (name: string) => string;
    moved: (name: string, day: string) => string;
    history: string;
    delete: string;
  };
  log: {
    title: string;
    text: string;
    new: string;
    create: string;
    editing: string;
    what: string;
    whatHint: string;
    day: string;
    by: string;
    cost: (currency: string) => string;
    /** What a cost is called where it isn’t typed. */
    costs: string;
    costWrong: string;
    about: string;
    task: string;
    guide: string;
    all: string;
    seeAll: string;
    /** "6 entries". */
    entries: (n: number) => string;
    /** "2 photos", for those who can't see the picture of a camera. */
    photos: (n: number) => string;
    photosText: string;
    currency: string;
    delete: string;
  };
  map: {
    /** What the drawing is, for those who can't see it: "Map of Solbacka". */
    of: (property: string) => string;
    title: string;
    adjust: string;
    /** On a property without one: what it is, and how it starts. */
    none: string;
    start: string;
    turn: string;
    /** "One square is 5 m." */
    square: (metres: number) => string;
    drag: string;
    plan: string;
    /** What a building that can be dragged, or a corner of something, is called. */
    move: (name: string) => string;
    corner: (n: number) => string;
    newCorner: (n: number) => string;
    removeCorner: string;
    notDrawn: string;
    ground: string;
    noGround: string;
    add: string;
    grounds: Record<GroundKind, string>;
    /** While something is being drawn: where to tap. */
    tap: Record<"area" | "line" | "point", string>;
    done: string;
    takeBack: string;
    /** How wide a path is, and how tall a tree is. */
    wide: string;
    tall: string;
    what: string;
    nameHint: string;
    /** On a thing outdoors without a spot. */
    show: string;
    /** Things outdoors that aren't on the map, to put there. */
    thingsLeft: string;
    opens: string;
    opensNothing: string;
    delete: string;
  };
  shape: {
    title: string;
    /** "9 × 6 m · gable roof". */
    size: (length: string, width: string) => string;
    notYet: string;
    text: string;
    /** Leads to where people connect one. */
    assistant: string;
    put: string;
    takeOff: string;
    off: (name: string) => string;
    preview: string;
    length: string;
    width: string;
    walls: string;
    roof: string;
    roofs: Record<Roof, string>;
    /** In a sentence: "gable roof". */
    /** What its walls follow, seen from above. */
    footprint: string;
    footprints: Record<"plan" | "box", string>;
    roofed: Record<Roof, string>;
    roofHeight: string;
    turned: string;
    paint: string;
    paints: Record<Paint, string>;
    roofPaint: string;
    roofPaints: Record<RoofPaint, string>;
    stands: string;
    openings: string;
    kinds: Record<OpeningKind, string>;
    kind: string;
    wall: string;
    wallsBy: Record<Wall, string>;
    /** Which side is the front. */
    sides: string;
    fromLeft: string;
    fromBack: string;
    openingWidth: string;
    openingHeight: string;
    up: string;
    above: string;
    newOpening: string;
    editOpening: string;
    create: string;
    delete: string;
  };
  plan: {
    title: string;
    /** "Plan of Main house, upstairs", for those who can't see it. */
    of: (building: string, floor: string) => string;
    /** In a sentence, and on the button that opens it. 0 is the ground floor. */
    floor: (floor: number) => string;
    short: (floor: number) => string;
    floorsLabel: string;
    floors: (n: number) => string;
    placed: (n: number) => string;
    notYet: string;
    none: string;
    start: string;
    adjust: string;
    onFloor: string;
    drag: string;
    wall: (n: number) => string;
    across: string;
    deep: string;
    newCorner: string;
    takeOff: string;
    off: (name: string) => string;
    turn: string;
    roomsLeft: string;
    thingsLeft: string;
    between: string;
    overlap: (a: string, b: string) => string;
    outside: (room: string, metres: string) => string;
    tangled: (room: string) => string;
    /** On a thing without a spot. */
    show: string;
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

/** "2.4", or "2,4" in Swedish. */
export const amount = (n: number): string => n.toLocaleString(words.locale, { maximumFractionDigits: 2, useGrouping: false });
