// Every synced type of the app, for the server and the web app.
//
// Workouts, exercises and so on go by the ids that they have in export files,
// which are older than this schema: "ex-squat", or a random UUID. The ids of
// entities are made from those, as log/records.ts says. key is the
// one from the file, or "" if it follows from the entity's id. Fields that name
// something else have such an id too, and it may be of something that's gone.
//
// The Go server has the same types in internal/schema. A test compares them.
import { bool, define, number, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /**
   * All that one person logs. It's never shared, and everyone has only one, as
   * its id is made of theirs. Everything below is in its scope.
   */
  log: {
    root: true,
    fields: {
      createdAt: number(),
    },
  },
  exercise: {
    fields: {
      key: text(2000),
      name: text(2000),
    },
  },
  /** A workout. */
  session: {
    fields: {
      key: text(2000),
      startedAt: number(),
      /** Null while it's going on. */
      endedAt: number(),
      routineId: text(2000),
      /**
       * The exercises of the routine that it was started from, as a JSON array
       * of ids. "" is a workout without a routine.
       */
      plan: text(100_000),
    },
  },
  set: {
    fields: {
      key: text(2000),
      sessionId: text(2000),
      exerciseId: text(2000),
      /** In kilos, 0 for bodyweight. */
      weight: number(),
      reps: number(),
      warmup: bool(),
      at: number(),
    },
  },
  routine: {
    fields: {
      key: text(2000),
      name: text(2000),
      /** A JSON array of ids. */
      exercises: text(100_000),
      createdAt: number(),
    },
  },
});

export type Types = TypesOf<typeof schema.declared>;
type Roots = RootsOf<typeof schema.declared>;
export type TypeName = keyof Types;

declare module "platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends Roots {}
}

export const { defaults, maxLength } = schema;
