// How a plan from a file becomes a new one. See web/platform/transfer.ts.
import type { Copying } from "platform/transfer.ts";
import { parseDate } from "./dates.ts";
import { asPi, dayId, parentId } from "./model.ts";

const DATES = ["stateDate", "fixedUntil", "birthDate", "preschoolDate", "start", "end", "date"];
const pi = (parent: unknown) => asPi(parent as number | null);

export const copying: Copying = {
  ids: {
    child: "random",
    parent: (plan, { parent }) => parentId(plan, pi(parent)),
    topup: "random",
    rule: "random",
    yearGoal: "random",
    day: (plan, { date, parent }) => (date ? dayId(plan, String(date), pi(parent)) : undefined),
  },
  idsIn: { day: { leave: ["off"] } },
  // Butterbean's files from then look the same, and have plans too, but never a parent or a child.
  marks: ["parent", "child"],
  check: (entity) => ({ ...entity, fields: Object.fromEntries(Object.entries(entity.fields).filter(([name, value]) => !DATES.includes(name) || parseDate(String(value)))) }),
  root: (fields) => ({ ...fields, name: fields["name"] || "Plan" }),
};
