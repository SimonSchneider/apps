// Code generated from internal/schema by `make generate`. DO NOT EDIT.
import type { Merge } from "platform/schema.ts";

export interface Types {
  household: {
    name: string;
  };
  list: {
    name: string;
  };
  listItem: {
    name: string;
    checked: boolean;
    createdAt: number | null;
    quantity: string;
    shop: string | null;
  };
  book: {
    name: string;
  };
  recipe: {
    title: string;
    servings: number | null;
    notes: string;
  };
  ingredient: {
    recipe: string | null;
    text: string;
    quantity: number | null;
    name: string;
    preparation: string;
  };
  step: {
    recipe: string | null;
    text: string;
  };
  overwritten: {
    about: string | null;
    entity: string | null;
    kind: string;
    field: string;
    value: string;
    at: number | null;
  };
}

export type TypeName = keyof Types;

export type RootTypeName = | "household" | "list" | "book";

// This is how the shared code knows them.
type AppTypes = Types;
type AppRoots = Record<RootTypeName, true>;
declare module "platform/schema.ts" {
  interface Types extends AppTypes {}
  interface RootTypes extends AppRoots {}
}

/** Values of fields that were never written, or were set to null. */
export const defaults: { [T in TypeName]: Types[T] } = {
  household: { name: "" },
  list: { name: "" },
  listItem: { name: "", checked: false, createdAt: null, quantity: "", shop: null },
  book: { name: "" },
  recipe: { title: "", servings: null, notes: "" },
  ingredient: { recipe: null, text: "", quantity: null, name: "", preparation: "" },
  step: { recipe: null, text: "" },
  overwritten: { about: null, entity: null, kind: "", field: "", value: "", at: null },
};

/** Longest value the server accepts, for use as an input's maxLength. */
export const maxLength = {
  household: { name: 100 },
  list: { name: 100 },
  listItem: { name: 200, quantity: 100 },
  book: { name: 100 },
  recipe: { title: 200, notes: 10000 },
  ingredient: { text: 500, name: 200, preparation: 200 },
  step: { text: 5000 },
  overwritten: { kind: 50, field: 50, value: 10000 },
} as const;

/** How two changes to a field are combined. For all others the last one wins. */
export const merging: Partial<Record<string, Partial<Record<string, Merge>>>> = {
  listItem: { name: "words", quantity: "amounts" },
  recipe: { title: "words", servings: "keep", notes: "prose" },
  ingredient: { text: "words", preparation: "words" },
  step: { text: "words" },
};

/** Fields that are worked out from another one, and written together with it. */
export const workedOutFrom: Partial<Record<string, Partial<Record<string, string>>>> = {
  ingredient: { quantity: "text", name: "text" },
};

/** Types that are lines of something, and the field that says of what. */
export const partOf: Partial<Record<string, string>> = { ingredient: "recipe", step: "recipe" };
