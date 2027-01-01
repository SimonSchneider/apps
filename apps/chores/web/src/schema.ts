// Every synced type of the app, for the server and the web app.
//
// Days are text such as "2026-12-24". When a chore is due isn't stored: it
// follows from these fields and from when it was done, by the rules in due.ts.
//
// The Go server has the same types in internal/schema. A test compares them.
import { define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /** A list of chores, which people can share. Everything below is in its scope. */
  list: {
    root: true,
    fields: {
      name: text(100),
      /** Its id in the old app, if it's from there. */
      key: text(64),
    },
  },
  chore: {
    fields: {
      name: text(200),
      /** A page that helps with it. */
      link: text(2000),
      /**
       * "days" is so many days after it was last done, "on" is on certain days,
       * and "" is once.
       */
      repeat: text(10),
      /** The days, for "days". */
      interval: number(),
      /**
       * The days, for "on": "week 1 4" is Mondays and Thursdays, "month 31" the
       * last day of a month if it's shorter, and "year 12-24" Christmas Eve.
       */
      on: text(40),
      /** When it's due for the first time, or "" for at once. */
      date: text(10),
      /** The day it was made. */
      createdOn: text(10),
      /** How often to do it in all, or null for as long as it's there. */
      times: number(),
      /**
       * Someone moved it to another day, "tomorrow" for example. That only
       * counts while the day it was last done is still movedFrom, which is "" for
       * never. So doing it ends the move, without a write that could get lost.
       */
      movedTo: text(10),
      movedFrom: text(10),
      /** Its id in the old app, if it's from there. */
      key: text(64),
    },
  },
  /**
   * A chore was done on a day. Its id is made of the chore's and the day, so
   * that two people who tick the same thing mean the same.
   */
  done: {
    fields: {
      chore: ref(),
      day: text(10),
      /**
       * The day it was due then, before anyone moved it. Doing Monday's chore on
       * Sunday counts for Monday.
       */
      due: text(10),
      /** Who did it, or "" if that's not known. */
      name: text(200),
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
