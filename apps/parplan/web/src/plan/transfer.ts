// Plans in a file: to keep, or to move to another account or server. It's what
// a program gets with a backup token too, see store.Export on the server.
import type { Fields } from "platform/sync/protocol.ts";
import type { Store } from "platform/sync/store.ts";
import { defaults, maxLength, type Types } from "../schema.gen.ts";
import { parseDate } from "./dates.ts";
import { asPi, dayId, parentId } from "./model.ts";

type Type = keyof Types;
interface Saved {
  id: string;
  type: Type;
  scope: string;
  fields: Fields;
}

export function exportPlans(store: Store): { entities: Saved[] } {
  const types = Object.keys(defaults) as Type[];
  return { entities: types.flatMap((type) => store.all(type).map(({ id, type: _, scope, ...fields }) => ({ id, type, scope, fields: fields as unknown as Fields }))) };
}

/** What's in a file, or undefined if it isn't one of ours. Leaves out what this version doesn't know. */
export function readPlans(text: string): Saved[] | undefined {
  let entities: unknown;
  try {
    entities = JSON.parse(text)?.entities;
  } catch {
    return undefined;
  }
  if (!Array.isArray(entities)) return undefined;
  const known = entities.filter((e) => typeof e?.id === "string" && typeof e.scope === "string" && Object.hasOwn(defaults, e.type) && e.fields && typeof e.fields === "object");
  // Butterbean's files look the same, and have plans too, but never a parent or a child.
  if (!known.some((e) => e.type === "parent" || e.type === "child")) return undefined;
  return known.map(({ id, type, scope, fields }) => ({ id, type, scope, fields: checked(type, fields) }));
}

const DATES = new Set(["stateDate", "fixedUntil", "birthDate", "preschoolDate", "start", "end", "date"]);

/** The server refuses fields that aren't as they should be, and with them the whole plan. */
function checked(type: Type, fields: Record<string, unknown>): Fields {
  const out: Fields = {};
  for (const [name, standard] of Object.entries(defaults[type])) {
    const value = fields[name];
    // What's null when it's missing is a number, or the id of a child.
    if (standard === null ? typeof value !== (name === "child" ? "string" : "number") : typeof value !== typeof standard) continue;
    if (typeof value !== "string") out[name] = value as number | boolean;
    else if (!DATES.has(name)) out[name] = value.slice(0, (maxLength[type] as Record<string, number>)[name]);
    else if (parseDate(value)) out[name] = value;
  }
  return out;
}

/**
 * Adds the plans as new ones, which are the user's own. So a plan that's still
 * here, maybe with others in it, stays as it is. Returns the ids.
 */
export function importPlans(store: Store, saved: Saved[]): string[] {
  return store.batch(() =>
    saved.flatMap((root) => {
      if (root.type !== "plan") return [];
      const name = String(root.fields["name"] ?? "") || "Plan";
      const plan = store.createRoot("plan", { ...root.fields, name: store.get("plan", root.id) ? `${name.slice(0, 92)} (kopia)` : name });
      const inside = saved.filter((e) => e.scope === root.id);
      const children = new Map(inside.flatMap((e) => (e.type === "child" ? [[e.id, store.create("child", plan, e.fields)]] : [])));
      for (const { type, fields } of inside) {
        const child = children.get(String(fields["child"])) ?? null;
        const parent = asPi(fields["parent"] as number | null);
        if (type === "parent") store.put("parent", parentId(plan, parent), plan, { ...fields, parent });
        else if (type === "topup" || type === "rule" || type === "yearGoal") store.create(type, plan, { ...fields, child });
        else if (type === "day" && fields["date"]) {
          const date = String(fields["date"]);
          const leave = fields["leave"] === "off" ? "off" : (children.get(String(fields["leave"])) ?? "");
          store.put("day", dayId(plan, date, parent), plan, { ...fields, parent, leave });
        }
      }
      return [plan];
    }),
  );
}
