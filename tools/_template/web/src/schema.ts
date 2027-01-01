// Every synced type of the app, for the server and the web app. The server
// validates edits against them.
//
// Once people use the app, fields and types may be added freely, but never
// renamed, removed or given another kind: devices can hold old edits.
// docs/adding-data.md says how to choose them.
import { bool, define, number, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /** A list, which people can share. Its items are in its scope. */
  list: {
    root: true,
    fields: {
      name: text(100),
    },
  },
  item: {
    fields: {
      text: text(500),
      done: bool(),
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
