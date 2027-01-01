// What the shared code knows about an app's data. Its schema.ts declares the
// types with define.ts, and adds them to the interfaces here.
import type { Declared } from "./define.ts";
import type { Fields } from "./sync/protocol.ts";

/** The app's synced types and their fields. */
export interface Types {}
export type TypeName = keyof Types;

/** The names of the types that can be shared. */
export interface RootTypes {}
export type RootTypeName = keyof RootTypes & TypeName;

/** How two changes to a field are combined. For all others the last one wins. */
export type Merge = "words" | "prose" | "amounts" | "keep";

type PerField<T> = Partial<Record<string, Partial<Record<string, T>>>>;

/** What define.ts makes of the types. */
export interface Schema {
  declared: Record<string, Declared>;
  defaults: Record<string, Fields>;
  maxLength: PerField<number>;
  merging: PerField<Merge>;
  workedOutFrom: PerField<string>;
  partOf: Partial<Record<string, string>>;
}

/** What tells one app's data from another's. */
export interface AppData {
  /** What the names of databases and locks start with. Never change it, as the data on people's devices is under it. */
  name: string;
  /** Of the on-device database. It can't go down. */
  version: number;
  schema: Schema;
}
