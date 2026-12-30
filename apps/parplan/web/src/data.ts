import type { AppData } from "platform/schema.ts";
import * as schema from "./schema.gen.ts";

/** What the shared code needs to know to keep this app's data. */
export const data: AppData = { name: "parplan", version: 1, schema };
