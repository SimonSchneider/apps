import type { AppData } from "../schema.ts";
import * as schema from "./schema.gen.ts";

/** The small app that the shared code is tested with, see internal/platform/platformtest. */
export const data: AppData = { name: "test", version: 2, schema };
