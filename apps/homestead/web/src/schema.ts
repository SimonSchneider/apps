// Every synced type of the app, for the server and the web app. The server
// validates edits against them.
//
// Once people use the app, fields and types may be added freely, but never
// renamed, removed or given another kind: devices can hold old edits.
// docs/adding-data.md says how to choose them.
//
// Days are text such as "2026-12-24", or "" for none.
import { bool, define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /** The houses and the land around them, which people share. Everything below is in its scope. */
  property: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  /** A building, a room, or an area outdoors. */
  place: {
    fields: {
      name: text(100),
      /** The place that it's in, or null for one that's in no other. */
      inside: ref(),
      /** "building", "room" or "outdoors", or "" for anything else. */
      kind: text(20),
      note: text(5000, { merge: "words" }),
      createdAt: number(),
    },
  },
  /** Something worth knowing about: the heat pump, the stove, the mower. */
  thing: {
    fields: {
      name: text(200),
      /** The place where it is, or null if nobody said. */
      place: ref(),
      make: text(100),
      model: text(100),
      serial: text(100),
      /** The day it was bought, and the last day of its warranty. */
      bought: text(10),
      warrantyUntil: text(10),
      note: text(5000, { merge: "words" }),
      createdAt: number(),
    },
  },
  /** A line about a thing or a place: "Filter" is "G4, 250 × 300 mm". */
  fact: {
    fields: {
      /** The thing or the place. */
      about: ref(),
      label: text(100),
      value: text(500),
      /** Guests see it too, see guests.ts. */
      guests: bool(),
      createdAt: number(),
    },
  },
  /** How something is done, step by step: closing the house for winter. */
  guide: {
    fields: {
      name: text(200),
      /** The place or the thing that it's about, or null for the whole property. */
      about: ref(),
      /** When it's for, in people's own words: "Winter". Guides with the same one are shown together. */
      occasion: text(50),
      createdAt: number(),
    },
  },
  /** One thing to do in a guide. */
  step: {
    fields: {
      guide: ref(),
      /** Where it comes among the guide's steps, see platform/order.ts. */
      position: number(),
      text: text(2000, { merge: "words" }),
      /** A thing or a place to open from the step, or null. */
      about: ref(),
      /**
       * When it was done in the round that's under way, in milliseconds, or
       * null. It's here and not on the device, so that two people who close
       * the house together see what the other has done.
       */
      doneAt: number(),
    },
  },
  /** Someone to call: the plumber, the chimney sweep, a neighbour. */
  contact: {
    fields: {
      name: text(100),
      /** What they're called for: "Plumber". */
      role: text(100),
      phone: text(50),
      email: text(200),
      /** The place or the thing that they look after, or null. */
      about: ref(),
      note: text(5000, { merge: "words" }),
      /** Guests see the name, what they're called for and the phone number. */
      guests: bool(),
      createdAt: number(),
    },
  },
  /**
   * A photo of a place or a thing. The photo itself isn't synced like this:
   * devices fetch and keep it by the id that's here, see platform/uploads.
   */
  file: {
    fields: {
      /** The place or the thing that it's of. */
      about: ref(),
      /** The id of the photo itself. It's set once and never changes. */
      upload: text(64),
      /** What it shows, in people's own words. */
      name: text(200),
      /** What kind of file it is, as a MIME type: "image/jpeg". */
      format: text(100),
      createdAt: number(),
    },
  },
});

export type Types = TypesOf<typeof schema.declared>;
type Roots = RootsOf<typeof schema.declared>;

declare module "platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends Roots {}
}

export const { defaults, maxLength } = schema;
