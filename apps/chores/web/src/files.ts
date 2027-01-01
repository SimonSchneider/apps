// How a list from a file becomes a new one. See web/platform/transfer.ts.
import type { Copying } from "platform/transfer.ts";

export const copying: Copying = {
  ids: {
    chore: "random",
    done: (_, { chore, day }) => (chore && day ? `${chore}-${day}` : undefined),
  },
  marks: ["chore", "done"],
  // What's imported from the old app again goes to the list with its key, so there can only be one.
  root: ({ key, ...fields }, store) => ({ ...fields, ...(key && !store.all("list").some((l) => l.key === key) && { key }) }),
};
