// How a property from a file becomes a new one. See web/platform/transfer.ts.
import type { Copying } from "platform/transfer.ts";
import { tickId } from "./guides.ts";

export const copying: Copying = {
  uploads: { file: ["upload", "words"] },
  // What a guide's text links to is another thing in the copy.
  idsWithin: { guide: ["text"] },
  ids: {
    place: "random",
    opening: "random",
    ground: "random",
    thing: "random",
    fact: "random",
    guide: "random",
    tick: (_, { guide, item }) => (typeof guide === "string" && typeof item === "string" ? tickId(guide, item) : undefined),
    step: "random",
    contact: "random",
    file: "random",
    task: "random",
    record: "random",
    report: "random",
  },
};
