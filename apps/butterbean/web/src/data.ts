import type { AppData } from "platform/schema.ts";
import { schema } from "./schema.ts";

/** What the shared code needs to know to keep this app's data. */
export const data: AppData = { name: "butterbean", version: 2, schema };
