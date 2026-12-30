// Reads what export-chores.py saved from the old app, chore-tracker. It has the
// old tables as they were, with days as numbers since 1970.
import type { Store } from "platform/sync/store.ts";
import { chores as known } from "./chores.ts";
import { fromNumber } from "./days.ts";
import type { Types } from "./schema.gen.ts";
import { maxLength } from "./schema.gen.ts";

interface OldFile {
  user: { id: string; display_name: string }[];
  chore_list: { id: string; name: string }[];
  chore: {
    id: string;
    name: string;
    interval: number;
    last_completion: number;
    snoozed_for: number;
    created_at: number;
    chore_list_id: string;
    repeats_left: number;
    chore_type: string;
    link: string | null;
  }[];
  chore_event: { chore_id: string; occurred_at: number; event_type: string; created_by: string }[];
}

export interface OldChore {
  key: string;
  fields: Partial<Types["chore"]>;
  /** The oldest first, and at most one for each day. */
  dones: { day: string; name: string }[];
}

export interface OldList {
  key: string;
  name: string;
  chores: OldChore[];
}

/** Fails if it's another kind of file. */
export function readOld(text: string): OldList[] {
  const file = JSON.parse(text) as OldFile & { format?: string };
  if (file?.format !== "chore-tracker" || ![file.user, file.chore_list, file.chore, file.chore_event].every(Array.isArray)) throw new Error("not an export");
  const names = new Map(file.user.map((u) => [u.id, u.display_name]));
  const events = new Map<string, OldFile["chore_event"]>();
  for (const e of file.chore_event) events.set(e.chore_id, [...(events.get(e.chore_id) ?? []), e]);
  return file.chore_list.map((list) => ({
    key: list.id,
    name: list.name.slice(0, maxLength.list.name),
    chores: file.chore.filter((c) => c.chore_list_id === list.id).map((c) => convert(c, events.get(c.id) ?? [], names)),
  }));
}

function convert(c: OldFile["chore"][number], events: OldFile["chore_event"], names: Map<string, string>): OldChore {
  const days = new Map<number, string>();
  for (const e of events) if (e.event_type === "complete") days.set(e.occurred_at, names.get(e.created_by) ?? "");
  const finished = c.repeats_left === 0;
  // A chore with a date keeps it in last_completion until it's done.
  const waits = c.chore_type === "date" && !finished;
  if (c.last_completion && !waits && !days.has(c.last_completion)) days.set(c.last_completion, "");
  const dones = [...days].sort(([a], [b]) => a - b).map(([day, name]) => ({ day: fromNumber(day), name }));
  const repeats = c.interval > 0;
  const last = dones.at(-1);
  const fields: Partial<Types["chore"]> & { createdOn: string; movedTo: string; movedFrom: string } = {
    key: c.id,
    name: c.name.slice(0, maxLength.chore.name),
    link: (c.link ?? "").slice(0, maxLength.chore.link),
    repeat: repeats ? "days" : "",
    interval: repeats ? c.interval : null,
    date: waits ? fromNumber(c.last_completion) : "",
    createdOn: fromNumber(c.created_at),
    times: c.repeats_left < 0 || (!repeats && !finished) ? null : c.repeats_left + dones.length,
    movedTo: "",
    movedFrom: "",
  };
  if (c.snoozed_for !== 0 && !finished) {
    fields.movedTo = fromNumber((c.last_completion ? c.last_completion + c.interval : c.created_at) + c.snoozed_for);
    fields.movedFrom = last?.day ?? "";
  }
  return { key: c.id, fields, dones };
}

export interface Added {
  lists: number;
  chores: number;
  dones: number;
}

/**
 * Adds what's missing. Things from the old app keep their old ids as keys, so
 * the same file adds nothing the second time, and a newer one only what's new.
 * What someone deleted here stays deleted. With only: "count", nothing happens.
 */
export function addOld(store: Store, lists: OldList[], only?: "count"): Added {
  const added: Added = { lists: 0, chores: 0, dones: 0 };
  const mine = new Map(store.all("list").filter((l) => l.key && store.can("editor", l.id)).map((l) => [l.key, l.id]));
  const everything = new Map(store.entities().map((e) => [e.id, e]));
  const byKey = new Map([...everything.values()].filter((e) => e.type === "chore" && e.fields["key"]).map((e) => [`${e.scope} ${e.fields["key"]}`, e.id]));
  const now = known(store);
  const write = (f: () => void) => only || f();
  store.batch(() => {
    for (const list of lists) {
      let scope = mine.get(list.key);
      if (!scope) {
        added.lists++;
        write(() => (scope = store.createRoot("list", { name: list.name, key: list.key })));
      }
      for (const old of list.chores) {
        let id = scope && byKey.get(`${scope} ${old.key}`);
        if (id && everything.get(id)?.fields["deleted"] === true) continue;
        const here = id ? now.get(id) : undefined;
        if (!id) {
          added.chores++;
          write(() => (id = store.create("chore", scope!, old.fields)));
        }
        for (const done of old.dones) {
          const doneId = `${id}-${done.day}`;
          if (id && everything.has(doneId)) continue;
          added.dones++;
          write(() => store.put("done", doneId, scope!, { chore: id!, day: done.day, name: done.name }));
        }
        // It may have been moved since the last file, if nothing was done here since.
        const last = old.dones.at(-1)?.day ?? "";
        const lastHere = here?.dones[0]?.day ?? "";
        const moved = old.fields.movedTo !== here?.row.movedTo || old.fields.movedFrom !== here?.row.movedFrom;
        if (here && old.fields.movedTo && last >= lastHere && moved) {
          write(() => store.update(here.row, { movedTo: old.fields.movedTo!, movedFrom: old.fields.movedFrom! }));
        }
      }
    }
  });
  return added;
}
