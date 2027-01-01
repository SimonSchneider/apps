import { join } from "node:path";
import { buildServer } from "../../../server/build.mjs";

const here = import.meta.dirname;
await buildServer({ name: "test", source: join(here, "app.ts"), migrations: join(here, "../../../internal/platform/platformtest/migrations"), out: join(here, "build") });
