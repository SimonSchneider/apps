// Code generated from internal/schema by `make generate`. DO NOT EDIT.
import type { Merge } from "platform/schema.ts";

export interface Types {
  log: {
    createdAt: number | null;
  };
  exercise: {
    key: string;
    name: string;
  };
  session: {
    key: string;
    startedAt: number | null;
    endedAt: number | null;
    routineId: string;
    plan: string;
  };
  set: {
    key: string;
    sessionId: string;
    exerciseId: string;
    weight: number | null;
    reps: number | null;
    warmup: boolean;
    at: number | null;
  };
  routine: {
    key: string;
    name: string;
    exercises: string;
    createdAt: number | null;
  };
}

export type TypeName = keyof Types;

export type RootTypeName = | "log";

// This is how the shared code knows them.
type AppTypes = Types;
type AppRoots = Record<RootTypeName, true>;
declare module "platform/schema.ts" {
  interface Types extends AppTypes {}
  interface RootTypes extends AppRoots {}
}

/** Values of fields that were never written, or were set to null. */
export const defaults: { [T in TypeName]: Types[T] } = {
  log: { createdAt: null },
  exercise: { key: "", name: "" },
  session: { key: "", startedAt: null, endedAt: null, routineId: "", plan: "" },
  set: { key: "", sessionId: "", exerciseId: "", weight: null, reps: null, warmup: false, at: null },
  routine: { key: "", name: "", exercises: "", createdAt: null },
};

/** Longest value the server accepts, for use as an input's maxLength. */
export const maxLength = {
  log: { },
  exercise: { key: 2000, name: 2000 },
  session: { key: 2000, routineId: 2000, plan: 100000 },
  set: { key: 2000, sessionId: 2000, exerciseId: 2000 },
  routine: { key: 2000, name: 2000, exercises: 100000 },
} as const;

/** How two changes to a field are combined. For all others the last one wins. */
export const merging: Partial<Record<string, Partial<Record<string, Merge>>>> = {
};

/** Fields that are worked out from another one, and written together with it. */
export const workedOutFrom: Partial<Record<string, Partial<Record<string, string>>>> = {
};

/** Types that are lines of something, and the field that says of what. */
export const partOf: Partial<Record<string, string>> = { };
