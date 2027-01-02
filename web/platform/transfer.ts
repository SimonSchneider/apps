// What people have, as a file: to keep, or to open on another device, in
// another account or on another server. It works on the device, also offline.
// A program gets the same with a backup token (server/backups.ts), so a backup
// opens the same way.
//
// Opening a file never changes what's here. Everything in it becomes new, with
// new ids and whoever opens it as the owner, as what it was saved from may
// still be here, maybe with others in it.
import type { RootTypeName, Schema, TypeName } from "./schema.ts";
import { FILE_VERSION, type Fields, type Saved, type SavedFile } from "./sync/protocol.ts";
import type { Store } from "./sync/store.ts";
import type { Uploads } from "./uploads/uploads.ts";

/** What an app says about its types, so that a copy of something is like the original. */
export interface Copying {
  /**
   * How things of each type get their ids: "random", or by what they're about,
   * for those that two devices may make at the same time. That gets the id of
   * the new scope and the fields, with references to new things, and returns
   * nothing for what makes no sense. It has to be the same as where the app
   * makes them.
   */
  ids: { [T in Exclude<TypeName, RootTypeName>]: "random" | ((scope: string, fields: Fields) => string | undefined) };
  /** Text fields that may hold an id, which ref() fields are known to, and what else they may say: { day: { leave: ["off"] } }. */
  idsIn?: { [T in TypeName]?: Record<string, readonly string[]> };
  /**
   * Text that people write, which may have ids in it among the words, as in a
   * link to something: { guide: ["text"] }. In a copy they're the new ids.
   */
  idsWithin?: { [T in TypeName]?: readonly string[] };
  /**
   * The fields that have the id of a photo or another file: { file: "upload" },
   * or several of a type: { file: ["upload", "words"] }. Those are saved along.
   * They keep their ids in a copy, as a file never changes.
   */
  uploads?: { [T in TypeName]?: string | readonly string[] };
  /** Types that tell the app's files from before they said whose they are. Without any there are none. */
  marks?: readonly TypeName[];
  /** Changes what's read from a file, or leaves it out. Values already are of the right kind. */
  check?: (entity: Saved) => Saved | undefined;
  /** Changes the fields of a copied root, for what only one may have. */
  root?: (fields: Fields, store: Store) => Fields;
}

const VALID_ID = /^[A-Za-z0-9_-]{8,64}$/;
/** What may be an id among other words. */
const ID_WITHIN = /[A-Za-z0-9_-]{8,64}/g;

/** Everything on this device, or only some scopes. */
export function saveAll(store: Store, scopes?: readonly string[]): SavedFile {
  const entities = Object.entries(store.schema.defaults).flatMap(([type, usual]) =>
    store.all(type as TypeName).flatMap((row): Saved[] => {
      const { id, type: _, scope, ...all } = row as { id: string; type: string; scope: string };
      if (scopes && !scopes.includes(scope)) return [];
      return [{ id, type, scope, fields: Object.fromEntries(Object.entries(all as Fields).filter(([name, value]) => value !== usual[name])) }];
    }),
  );
  return { app: store.app, version: FILE_VERSION, entities };
}

/** The ids of the photos and other files that saved things refer to. */
export function uploadsOf(entities: readonly Saved[], fields: Copying["uploads"] = {}): string[] {
  const ids = entities.flatMap((e) =>
    [(fields as Record<string, string | readonly string[]>)[e.type] ?? []].flat().flatMap((field) => {
      const id = e.fields[field];
      return typeof id === "string" && VALID_ID.test(id) ? [id] : [];
    }),
  );
  return [...new Set(ids)];
}

// With photos, a file is a line with the length of the JSON, then the JSON,
// and then the photos one after the other, as its `uploads` lists them. So
// nobody has to have all of them in memory. backup/backup makes the same of a
// backup. Without any, a file is the JSON alone.
const head = (app: string): string => `${app} file 1 `;

/** Makes what's saved into a file with its photos. Says how many couldn't be had, as when the device that has them is offline. */
export async function packFile(saved: SavedFile, fields: Copying["uploads"], uploads: Pick<Uploads, "read">): Promise<{ file: Blob; missing: number }> {
  const wanted = uploadsOf(saved.entities, fields);
  const found: { id: string; data: Blob }[] = [];
  for (const id of wanted) {
    const data = await uploads.read(id);
    if (data) found.push({ id, data });
  }
  const json = new Blob([JSON.stringify({ ...saved, uploads: found.map(({ id, data }) => ({ id, type: data.type, size: data.size })) } satisfies SavedFile)]);
  return { file: new Blob([`${head(saved.app)}${json.size}\n`, json, ...found.map((f) => f.data)], { type: "application/octet-stream" }), missing: wanted.length - found.length };
}

/** The JSON of a file, and the photos that come after it, if any. Undefined for one that's cut short or damaged. */
export async function unpackFile(app: string, file: Blob): Promise<{ text: string; uploads: { id: string; data: Blob }[] } | undefined> {
  const start = await file.slice(0, 200).text();
  if (!start.startsWith(head(app))) return { text: await file.text(), uploads: [] };
  const line = start.split("\n", 1)[0]!;
  const size = Number(line.slice(head(app).length));
  if (line.length === start.length || !Number.isSafeInteger(size) || size < 0) return undefined;
  let at = line.length + 1;
  const text = await file.slice(at, (at += size)).text();
  try {
    const listed: unknown = (JSON.parse(text) as Partial<SavedFile>).uploads ?? [];
    if (!Array.isArray(listed)) return undefined;
    const uploads = listed.map(({ id, type, size }: { id: unknown; type: unknown; size: unknown }) => {
      if (typeof id !== "string" || !VALID_ID.test(id) || !Number.isSafeInteger(size) || (size as number) < 0) throw new Error("a file is wrong");
      return { id, data: file.slice(at, (at += size as number), String(type)) };
    });
    return at === file.size ? { text, uploads } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What's in a file, or undefined if it isn't one of the app's. Leaves out what
 * this version doesn't know, and every value that its field can't hold, as the
 * server refuses those.
 */
export function readSaved({ app, schema }: { app: string; schema: Schema }, text: string, { marks = [], check }: Pick<Copying, "marks" | "check"> = {}): Saved[] | undefined {
  let file: Partial<SavedFile> | null;
  try {
    file = JSON.parse(text) as typeof file;
  } catch {
    return undefined;
  }
  const all: unknown = file?.entities;
  if (!file || !Array.isArray(all)) return undefined;
  const known = all.filter(
    (e): e is Saved => typeof e?.id === "string" && typeof e.scope === "string" && typeof e.type === "string" && Object.hasOwn(schema.defaults, e.type) && typeof e.fields === "object" && e.fields !== null && e.fields.deleted !== true,
  );
  const ours = file.app === undefined ? known.some((e) => (marks as readonly string[]).includes(e.type)) : file.app === app && Number(file.version) <= FILE_VERSION;
  if (!ours) return undefined;
  return known.flatMap(({ id, type, scope, fields }) => {
    const read = { id, type, scope, fields: fitting(schema, type, fields) };
    return check ? (check(read) ?? []) : [read];
  });
}

/** The fields that a type has, with a value that they can hold. */
function fitting(schema: Schema, type: string, fields: Fields): Fields {
  const { fields: declared } = schema.declared[type]!;
  return Object.fromEntries(
    Object.entries(declared).flatMap(([name, { kind, max }]) => {
      const value = Object.hasOwn(fields, name) ? fields[name] : undefined;
      switch (kind) {
        case "string":
          return typeof value === "string" ? [[name, value.slice(0, max)]] : [];
        case "ref":
          return typeof value === "string" ? [[name, value]] : [];
        case "number":
          return Number.isFinite(value) ? [[name, value!]] : [];
        case "bool":
          return typeof value === "boolean" ? [[name, value]] : [];
      }
    }),
  );
}

/** Adds what's in a file as new things, which are the user's own. Names what's still here a copy. Returns the new roots. */
export function addCopies(store: Store, saved: readonly Saved[], { ids: made, idsIn = {}, idsWithin = {}, root: rootFields }: Copying, copyOf: (name: string) => string): { type: RootTypeName; id: string }[] {
  const { declared } = store.schema;
  const isRoot = (e: Saved) => !!declared[e.type]!.root && e.id === e.scope;
  const idOf = (type: string) => (made as Record<string, "random" | ((scope: string, fields: Fields) => string | undefined)>)[type];
  return store.batch(() => {
    const ids = new Map<string, string>();
    const roots = saved.filter(isRoot).map((e) => {
      const name = e.fields["name"];
      const fields = typeof name === "string" && store.get(e.type as TypeName, e.id) ? { ...e.fields, name: copyOf(name.slice(0, declared[e.type]!.fields["name"]!.max - copyOf("").length)) } : e.fields;
      const type = e.type as RootTypeName;
      const id = store.createRoot(type, rootFields ? rootFields(fields, store) : fields);
      ids.set(e.id, id);
      return { type, id };
    });
    const inside = saved.filter((e) => !declared[e.type]!.root && ids.has(e.scope));
    // Where nothing else decides what comes first, ids do. So the new ones are in the order of the old ones.
    const old = [...new Set(inside.filter((e) => idOf(e.type) === "random").map((e) => e.id))].sort();
    const fresh = old.map((): string => crypto.randomUUID()).sort();
    old.forEach((id, i) => ids.set(id, fresh[i]!));

    const copied = ({ type, fields }: Saved): Fields => {
      const others = (idsIn as Record<string, Record<string, readonly string[]>>)[type] ?? {};
      const written = (idsWithin as Record<string, readonly string[]>)[type] ?? [];
      return Object.fromEntries(
        Object.entries(fields).flatMap(([name, value]) => {
          if (typeof value === "string" && written.includes(name)) return [[name, value.replace(ID_WITHIN, (id) => ids.get(id) ?? id)]];
          const words = others[name];
          if (typeof value !== "string" || (declared[type]!.fields[name]?.kind !== "ref" && !words) || words?.includes(value)) return [[name, value]];
          const id = ids.get(value);
          return id ? [[name, id]] : []; // to something that the file doesn't have
        }),
      );
    };
    const add = (e: Saved, id: string | undefined, fields: Fields) => {
      if (id && VALID_ID.test(id)) store.put(e.type as never, id, ids.get(e.scope)!, fields as never);
    };
    // What goes by what it's about comes first, as others may refer to it.
    for (const e of inside) {
      const how = idOf(e.type);
      if (typeof how !== "function") continue;
      const fields = copied(e);
      const id = how(ids.get(e.scope)!, fields);
      if (id) ids.set(e.id, id);
      add(e, id, fields);
    }
    for (const e of inside) if (idOf(e.type) === "random") add(e, ids.get(e.id), copied(e));
    return roots;
  });
}
