// An economy as a file: to keep, or to open on another device or in another
// account. A program gets the same with a backup token (store.Export on the
// server), so a backup opens the same way.
//
// Opening a file never changes an economy that is here. What is in the file
// becomes a new economy, which is the user's own, and everything in it gets a
// new id: an id is one thing in the whole database, and the economy that the
// file was saved from may still be here. The new ids are in the order of the
// old ones. Where two entries are the same in everything else, their ids
// decide which comes first (model/book.ts), and a copy has to count as its
// original does.
//
// Who takes part in an economy and what was deleted from it aren't in a file.
import type { Fields } from "platform/sync/protocol.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { defaults, maxLength, type TypeName, type Types } from "../schema.gen.ts";
import { references } from "../ui/edit.ts";
import { kinds, type Book, type Kind } from "./book.ts";
import { creation } from "./economy.ts";
import { balanceId, rateId } from "./ids.ts";

/** One entity in a file. */
export interface Saved {
  id: string;
  type: TypeName;
  scope: string;
  fields: Fields;
}

export interface SavedFile {
  entities: Saved[];
}

/** An economy with everything in it, as a file. */
export function savedFile(book: Book): SavedFile {
  const saved = ({ id, type, scope, ...fields }: Row<TypeName>): Saved => ({ id, type, scope, fields: fields as unknown as Fields });
  return { entities: [saved(book.economy), ...kinds.flatMap((kind) => (book[kind] as Row<Kind>[]).map(saved))] };
}

/**
 * "pefi-vart-hem-2026-12-31.json": the economy's name and the day (YYYY-MM-DD)
 * it was saved. Of the name, the letters a to z and the digits, as not every
 * browser saves a file under another letter: å is a, and one that has no such
 * letter in it is left out.
 */
export function fileName(economy: string, date: string): string {
  const words = economy.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const name = words.join("-").slice(0, 40).replace(/-$/, "");
  return `pefi-${name || "economy"}-${date}.json`;
}

/**
 * What a file has, or undefined if it isn't one of Pefi's: those have an
 * economy. Leaves out what this version doesn't know, and every value that
 * isn't what its field holds, as the server refuses those.
 */
export function readSaved(text: string): Saved[] | undefined {
  let entities: unknown;
  try {
    entities = (JSON.parse(text) as { entities?: unknown } | null)?.entities;
  } catch {
    return undefined;
  }
  if (!Array.isArray(entities)) return undefined;
  const known = (entities as (Partial<Saved> | null)[]).filter((e): e is Saved => typeof e?.id === "string" && typeof e.scope === "string" && typeof e.type === "string" && Object.hasOwn(defaults, e.type) && typeof e.fields === "object" && e.fields !== null && e.fields["deleted"] !== true);
  if (!known.some(isEconomy)) return undefined;
  return known.map(({ id, type, scope, fields }) => ({ id, type, scope, fields: checked(type, fields) }));
}

const isEconomy = (e: Saved): boolean => e.type === "economy" && e.id === e.scope;

/** The fields of a type that a file has a fitting value for. A reference is still the id that the file has. */
function checked(type: TypeName, fields: Fields): Fields {
  const out: Fields = {};
  const refs: Record<string, unknown> = type === "economy" ? {} : references[type];
  for (const [name, standard] of Object.entries(defaults[type])) {
    const value = fields[name];
    if (name in refs) {
      if (typeof value === "string") out[name] = value;
    } else if (typeof value === "string") {
      if (typeof standard === "string") out[name] = value.slice(0, (maxLength[type] as Record<string, number>)[name]);
    } else if (typeof value === "number") {
      if (standard === null && Number.isFinite(value)) out[name] = value;
    } else if (typeof value === "boolean" && typeof standard === "boolean") out[name] = value;
  }
  return out;
}

/**
 * Makes a new economy of each one in a file, and returns their ids. One that
 * is still here under the id it has in the file is named as a copy.
 */
export function openSaved(store: Store, saved: readonly Saved[], now = Date.now()): string[] {
  const inside = new Map<string, Saved[]>();
  for (const e of saved) {
    if (e.type === "economy") continue;
    const list = inside.get(e.scope);
    if (list) list.push(e);
    else inside.set(e.scope, [e]);
  }
  return saved.filter(isEconomy).map((root) => {
    const economy = crypto.randomUUID();
    const name = String(root.fields["name"] ?? "").trim() || "Economy";
    const fields = { ...root.fields, name: store.get("economy", root.id) ? `${name.slice(0, maxLength.economy.name - 7)} (copy)` : name, createdAt: now };
    // Not with the store's createRoot: see creation.
    store.apply([{ ...creation(economy, fields.name, now), fields }]);
    store.batch(() => {
      for (const { type, id, fields } of copied(economy, inside.get(root.id) ?? [])) store.put(type, id, economy, fields as Partial<Types[Kind]>);
    });
    return economy;
  });
}

/** What is in an economy of a file, as it is in the new one: with new ids, and references that follow them. */
function copied(economy: string, rows: readonly Saved[]): { type: Kind; id: string; fields: Fields }[] {
  const refs = (e: Saved) => Object.entries(references[e.type as Kind]) as [string, { to: Kind; then: "delete" | "clear" }][];
  // What belongs to something that the file doesn't have is left out, as it is deleted with it in the app.
  let kept = rows.slice();
  for (let before = -1; before !== kept.length; ) {
    before = kept.length;
    const types = new Map(kept.map((e) => [e.id, e.type]));
    kept = kept.filter((e) => refs(e).every(([name, rule]) => typeof e.fields[name] !== "string" || rule.then === "clear" || types.get(e.fields[name]) === rule.to));
  }
  const types = new Map(kept.map((e) => [e.id, e.type]));

  // A balance and a rate have ids that follow from what they are about (model/ids.ts). The others get random ones, in the order of the ids they had.
  const follows = (e: Saved) => e.type === "balance" || e.type === "rate";
  const old = [...new Set(kept.filter((e) => !follows(e)).map((e) => e.id))].sort();
  const fresh = old.map((): string => crypto.randomUUID()).sort();
  const ids = new Map(old.map((id, i) => [id, fresh[i]!]));

  const out: { type: Kind; id: string; fields: Fields }[] = [];
  for (const e of kept) {
    const fields = { ...e.fields };
    for (const [name, rule] of refs(e)) {
      const to = fields[name];
      if (typeof to === "string") fields[name] = types.get(to) === rule.to ? ids.get(to)! : null;
    }
    let id: string | undefined = ids.get(e.id);
    if (e.type === "balance" && typeof fields["account"] !== "string") continue;
    try {
      if (e.type === "balance") id = balanceId(String(fields["account"]), String(fields["date"] ?? ""));
      if (e.type === "rate") id = rateId(economy, String(fields["currency"] ?? ""));
    } catch {
      continue; // no such day, or no such currency
    }
    if (id !== undefined) out.push({ type: e.type as Kind, id, fields });
  }
  return out;
}
