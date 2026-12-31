// Pefi's Web Worker: it works out one forecast, off the page, and sends it as
// it grows (forecast/work.ts). The page starts one for every forecast, and
// ends it to cancel (forecast/runs.ts).
import { work } from "platform/worker.ts";
import type { Job, Update } from "./forecast/job.ts";
import { forecastWork } from "./forecast/work.ts";

work<Job, Update>((job, send) => forecastWork(job, send));
