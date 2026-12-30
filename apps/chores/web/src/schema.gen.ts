// Code generated from internal/schema by `make generate`. DO NOT EDIT.
import type { Merge } from "platform/schema.ts";

export interface Types {
  list: {
    name: string;
    key: string;
  };
  chore: {
    name: string;
    link: string;
    repeat: string;
    interval: number | null;
    on: string;
    date: string;
    createdOn: string;
    times: number | null;
    movedTo: string;
    movedFrom: string;
    key: string;
  };
  done: {
    chore: string | null;
    day: string;
    due: string;
    name: string;
  };
}

export type TypeName = keyof Types;

export type RootTypeName = | "list";

// This is how the shared code knows them.
type AppTypes = Types;
type AppRoots = Record<RootTypeName, true>;
declare module "platform/schema.ts" {
  interface Types extends AppTypes {}
  interface RootTypes extends AppRoots {}
}

/** Values of fields that were never written, or were set to null. */
export const defaults: { [T in TypeName]: Types[T] } = {
  list: { name: "", key: "" },
  chore: { name: "", link: "", repeat: "", interval: null, on: "", date: "", createdOn: "", times: null, movedTo: "", movedFrom: "", key: "" },
  done: { chore: null, day: "", due: "", name: "" },
};

/** Longest value the server accepts, for use as an input's maxLength. */
export const maxLength = {
  list: { name: 100, key: 64 },
  chore: { name: 200, link: 2000, repeat: 10, on: 40, date: 10, createdOn: 10, movedTo: 10, movedFrom: 10, key: 64 },
  done: { day: 10, due: 10, name: 200 },
} as const;

/** How two changes to a field are combined. For all others the last one wins. */
export const merging: Partial<Record<string, Partial<Record<string, Merge>>>> = {
};

/** Fields that are worked out from another one, and written together with it. */
export const workedOutFrom: Partial<Record<string, Partial<Record<string, string>>>> = {
};

/** Types that are lines of something, and the field that says of what. */
export const partOf: Partial<Record<string, string>> = { };
