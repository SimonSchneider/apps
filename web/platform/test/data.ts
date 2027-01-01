import { schema } from "../../../tests/server/app/schema.ts";
import type { RootsOf, TypesOf } from "../define.ts";
import type { AppData } from "../schema.ts";

declare module "../schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends RootsOf<typeof schema.declared> {}
}

/** The small app that the shared code is tested with. */
export const data: AppData = { name: "test", version: 2, schema };
