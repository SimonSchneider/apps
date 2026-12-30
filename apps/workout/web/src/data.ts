import type { AppData } from "platform/schema.ts";
import * as schema from "./schema.gen.ts";

/**
 * What the shared code needs to know to keep this app's data. The databases of
 * the app before this one are called "workout" and "workout-<account>", and
 * phones may still have some, see sync/before.ts. So these are called something
 * else.
 */
export const data: AppData = { name: "workout2", version: 1, schema };
