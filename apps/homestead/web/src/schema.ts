// Every synced type of the app, for the server and the web app. The server
// validates edits against them.
//
// Once people use the app, fields and types may be added freely, but never
// renamed, removed or given another kind: devices can hold old edits.
// docs/adding-data.md says how to choose them.
//
// Days are text such as "2026-12-24", or "" for none.
import { define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /** The houses and the land around them, which people share. Everything below is in its scope. */
  property: {
    root: true,
    fields: {
      name: text(100),
      /** What the costs in the log are in, such as "EUR", or "" for Swedish kronor. */
      currency: text(3),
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
      /**
       * Its shape on the map, for a building: a box with a roof. It's drawn
       * once it has x, y, length and width. Everything is in metres. On the
       * plot, x goes east and y goes south, from a point that can be anywhere.
       */
      x: number(),
      /** x and y are where the middle of the building stands. */
      y: number(),
      /** From its left to its right, along the ridge of the roof. */
      length: number(),
      /** From its back to its front. */
      width: number(),
      /** How high the walls are, up to the roof. */
      walls: number(),
      /** "gable", "hip", "lean-to" or "flat", or "" for the usual one. */
      roof: text(20),
      /** From the top of the walls to the top of the roof. */
      roofHeight: number(),
      /** Degrees clockwise, seen from above. At 0 its front faces south. */
      turned: number(),
      /** The colors of its walls and its roof, by the names in shapes.ts. */
      paint: text(20),
      roofPaint: text(20),
    },
  },
  /**
   * A door, a window or a chimney of a building. Where it is counts from the
   * building's back left corner, in metres, as if the building wasn't turned.
   */
  opening: {
    fields: {
      /** The building. */
      place: ref(),
      /** "door", "window", "gate" or "chimney". */
      kind: text(20),
      /** "front", "back", "left" or "right", or "" for what isn't in an outer wall. */
      wall: text(20),
      /** Its middle, from the left. It says nothing for what's in the left or the right wall. */
      x: number(),
      /** Its middle, from the back. It says nothing for what's in the front or the back wall. */
      y: number(),
      width: number(),
      /** How tall it is. For a chimney, how far it's above the roof's top. */
      height: number(),
      /** From the ground to its lower edge. */
      up: number(),
      createdAt: number(),
    },
  },
  /** What's on the ground between the buildings: grass, water, a path, a tree. */
  ground: {
    fields: {
      /** One of those in shapes.ts, which say if it's an area, a line or something that stands at each point. */
      kind: text(20),
      /** Where it is on the plot: "x,y x,y x,y", in metres as for buildings. */
      points: text(4000),
      /** How wide a line is, or how tall a tree is. */
      size: number(),
      name: text(100),
      /** The place that it is, to open from the map, or null. */
      place: ref(),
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
      createdAt: number(),
    },
  },
  /**
   * Something that has to be done, often again and again: sweeping the chimney.
   * When it's due isn't stored. It follows from these fields and from when it
   * was done, by the rules in platform/due.ts, which also says what these mean.
   */
  task: {
    fields: {
      name: text(200),
      /** The place or the thing that it's about, or null for the whole property. */
      about: ref(),
      note: text(5000, { merge: "words" }),
      repeat: text(10),
      interval: number(),
      on: text(40),
      date: text(10),
      createdOn: text(10),
      movedTo: text(10),
      movedFrom: text(10),
      createdAt: number(),
    },
  },
  /**
   * A line in the log: something was done on a day. Doing a task writes one,
   * and that's all that says that the task was done. Its id is then made of
   * the task's and the day, see upkeep.ts.
   */
  record: {
    fields: {
      /** What was done. For a task, what it was called then. */
      text: text(200),
      /** The place or the thing that it was done to, or null. */
      about: ref(),
      /** The task that it was, or null. */
      task: ref(),
      day: text(10),
      /** For a task: the day it was due then, before anyone moved it. */
      due: text(10),
      /** Who did it, in people's own words, or "" if nobody said. */
      by: text(200),
      /** In the property's currency, or null if nobody said. */
      cost: number(),
      note: text(5000, { merge: "words" }),
      createdAt: number(),
    },
  },
  /**
   * A photo of a place or a thing. The photo itself isn't synced like this:
   * devices fetch and keep it by the id that's here, see platform/uploads.
   */
  file: {
    fields: {
      /** The place, the thing or the record in the log that it's of. */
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
