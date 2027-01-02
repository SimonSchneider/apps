// What the tools for AI agents have in common: finding what an agent means,
// and describing what it can say.
import { Problem, type Input } from "../../../server/mcp.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { byName, type Place, type Thing } from "../web/src/places.ts";

export const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");
/** Without what's empty, which says nothing. */
export const filled = <T extends object>(all: T): Partial<T> => Object.fromEntries(Object.entries(all).filter(([, value]) => value !== "" && value !== null && value !== undefined)) as Partial<T>;
/** Names are sorted in no certain language, as the server doesn't know which one they're in. */
export const sorted = <T extends { id: string; name: string }>(rows: readonly T[]) => byName(rows, "en");

export function findProperty(data: Store, id: string): Row<"property"> {
  const property = data.get("property", id);
  if (!property) throw new Problem("There's no such property, or the user can't see it. list_properties has those that there are.");
  return property;
}

/** The place or the thing that something is about, for an answer. One that's gone isn't there. */
export function aboutOf(data: Store, { about, scope }: { about: string | null; scope: string }) {
  const subject = data.get("place", about ?? "") ?? data.get("thing", about ?? "");
  return subject?.scope === scope && { about: { id: subject.id, name: subject.name } };
}

/** The place or the thing that an agent means. */
export function findSubject(data: Store, scope: string, id: string): Place | Thing {
  const subject = data.get("place", id) ?? data.get("thing", id);
  if (subject?.scope !== scope) throw new Problem(`There's no place or thing "${id}" in this property.`);
  return subject;
}

/** People without an account read it, so an agent should think twice about what it writes there. */
export const shownToGuests = (row: { guests: boolean }) => row.guests && { shown_to_guests: true };

// Changing. Nothing is saved if a tool ends with a Problem, so what comes
// before one doesn't have to be taken back.

export function toChange(data: Store, id: string): Row<"property"> {
  const property = findProperty(data, id);
  if (!data.can("editor", id)) throw new Problem("The user may see this property, but not change it.");
  return property;
}

/** Something that's there already, by the id that the agent gave, or undefined for something new. */
export function existing<T extends "place" | "thing" | "fact" | "contact" | "guide" | "ground" | "record">(data: Store, type: T, scope: string, id: string | undefined): Row<T> | undefined {
  if (id === undefined) return undefined;
  const row = data.get(type, id);
  if (row?.scope !== scope) throw new Problem(`There's no ${type} "${id}" in this property. Leave out the id of a new one.`);
  return row;
}

export function nameOf(what: string, given: string | undefined, known: { name: string } | undefined): string {
  const name = given === undefined ? known?.name : oneLine(given);
  if (!name) throw new Problem(`A ${what} needs a name.`);
  return name;
}

/** An optional line: undefined stays undefined, which means that it stays as it is. */
export const line = (text: string | undefined) => (text === undefined ? undefined : oneLine(text));

/** What's given and not that already. */
export function different<T extends object>(row: T | undefined, fields: { [K in keyof T]?: T[K] | undefined }): Partial<T> {
  return Object.fromEntries(Object.entries(fields).filter(([name, value]) => value !== undefined && value !== row?.[name as keyof T])) as Partial<T>;
}

// Describing

export const upTo = (length: number, description?: string): Input => ({ type: "string", maxLength: length, ...(description && { description }) });
export const object = (properties: Record<string, Input>, required: string[] = []): Input => ({ type: "object", properties, required });
export const property: Input = { type: "string", description: "The property's id, from list_properties" };
export const idOf = (what: string): Input => ({ type: "string", description: `The id of a ${what} to change. Leave it out to add one` });
export const several = (description: string, properties: Record<string, Input>, required?: string[]): Input => ({ type: "array", minItems: 1, maxItems: 100, description, items: object(properties, required) });
