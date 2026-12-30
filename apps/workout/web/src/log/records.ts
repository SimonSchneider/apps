// A record is how exports have an entity, and how everything was stored before
// there were entities:
//
//   {"id":"ex-squat","type":"exercise","updatedAt":1767000000000,"deleted":false,"name":"Squat"}
//
// Files with them have to stay readable. internal/store/records.go is the other
// implementation, and testdata/records.json holds cases that both must agree on.
import { LOCAL } from "platform/sync/local.ts";
import type { Entity, Fields, Json, Op } from "platform/sync/protocol.ts";
import { defaults, type TypeName } from "../schema.gen.ts";

export type RecordType = Exclude<TypeName, "log">;

export interface LogRecord {
  id: string;
  type: RecordType;
  updatedAt: number;
  deleted: boolean;
  [field: string]: unknown;
}

const isRecordType = (type: unknown): type is RecordType => typeof type === "string" && type !== "log" && Object.hasOwn(defaults, type);

/** The id of a person's log. */
export const logId = (userId: string): string => `log_${userId}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The id of the entity for a record. It's the same on every device, so that an exercise that's added on two of them becomes one. */
export function entityId(log: string, recordId: string): string {
  return `${log}_${UUID.test(recordId) ? recordId.replaceAll("-", "") : `x${fnv1a(recordId)}`}`;
}

/** The reverse of entityId. */
export function recordId(e: { id: string; key: Json | undefined }): string {
  if (typeof e.key === "string" && e.key) return e.key;
  const hex = e.id.slice(e.id.lastIndexOf("_") + 1);
  return hex.length === 32 ? hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-") : e.id;
}

/** The 64-bit FNV-1a hash of a text. */
function fnv1a(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, "0");
}

/** Fields that hold a JSON array, which records have as such. */
const isList = (field: string) => field === "plan" || field === "exercises";

/** What to write for a record, or undefined if it's none that the app knows. Values that make no sense are left out. */
export function fromRecord(log: string, record: unknown): { type: RecordType; id: string; updatedAt: number; fields: Fields } | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  const r = record as Record<string, unknown>;
  if (typeof r["id"] !== "string" || !r["id"] || !isRecordType(r["type"])) return undefined;
  const fields = toFields(r["type"], r);
  for (const name in fields) if (fields[name] === null) delete fields[name];
  delete fields["key"];
  if (!UUID.test(r["id"])) fields["key"] = r["id"];
  fields["deleted"] = r["deleted"] === true;
  const updatedAt = typeof r["updatedAt"] === "number" ? Math.max(0, Math.floor(r["updatedAt"])) : 0;
  return { type: r["type"], id: entityId(log, r["id"]), updatedAt, fields };
}

/** The fields that are there, as they're stored. Those that make no sense are left out. */
export function toFields(type: RecordType, from: Record<string, unknown>): Fields {
  const fields: Fields = {};
  for (const [name, byDefault] of Object.entries(defaults[type])) {
    const value = from[name];
    if (value === null) fields[name] = null;
    else if (isList(name)) {
      if (Array.isArray(value) && value.every((id) => typeof id === "string")) fields[name] = JSON.stringify(value);
    } else if (byDefault === null ? typeof value === "number" && Number.isFinite(value) : typeof value === typeof byDefault) fields[name] = value as Json;
  }
  return fields;
}

/** The reverse of fromRecord. */
export function toRecord(e: Entity): LogRecord {
  let latest = "";
  for (const stamp of Object.values(e.stamps)) if (stamp > latest) latest = stamp;
  return {
    ...fromFields(e.type as RecordType, e.fields),
    id: recordId({ id: e.id, key: e.fields["key"] }),
    type: e.type as RecordType,
    updatedAt: stampTime(latest),
    deleted: e.fields["deleted"] === true,
  };
}

/** The reverse of toFields. What isn't there gets its default, or is left out if it may be missing. */
export function fromFields(type: RecordType, fields: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, byDefault] of Object.entries(defaults[type])) {
    const value = fields[name] ?? byDefault;
    if (name === "key") continue;
    if (isList(name)) {
      const list = parseList(value);
      if (list || name === "exercises") out[name] = list ?? [];
    } else if (name === "routineId") {
      if (value) out[name] = value;
    } else out[name] = value === null && name !== "endedAt" ? 0 : value;
  }
  return out;
}

function parseList(text: Json): string[] | undefined {
  try {
    const list = JSON.parse(String(text));
    return Array.isArray(list) ? list : undefined;
  } catch {
    return undefined;
  }
}

/** When something was written, in Unix milliseconds. */
export const stampTime = (stamp: string): number => parseInt(stamp.slice(0, 12), 16) || 0;

/** An account has one log, and this makes an edit of nobody's log one of theirs. */
export const adopt = (user: string) => (op: Op): Op => ({ ...op, id: logId(user) + op.id.slice(logId(LOCAL).length), scope: logId(user) });
