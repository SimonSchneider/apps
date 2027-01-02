// The sync protocol, for devices and the server.

export type Json = string | number | boolean | null;
export type Fields = Record<string, Json>;
export type Role = "viewer" | "editor" | "owner";

/** One edit: some fields of one entity. The stamp doubles as the edit's id. */
export interface Op {
  type: string;
  id: string;
  scope: string;
  fields: Fields;
  stamp: string;
  /** What the user started from, for fields where edits can be combined. */
  was?: Fields;
  /** What was added to a quantity or taken away from it. */
  add?: Fields;
  take?: Fields;
  create?: boolean;
  household?: string;
}

/** The merged state of an entity as the server knows it. */
export interface Entity {
  id: string;
  type: string;
  scope: string;
  fields: Fields;
  stamps: Record<string, string>;
}

/** The user's view of a scope, the unit of sharing. */
export interface Scope {
  id: string;
  type: string;
  role: Role;
  /** How many people have access. */
  members: number;
  /** Which of the user's households it is shared with. */
  households: string[];
  /** Opaque server checkpoint. Only send it back for this scope. */
  cursor: number;
}

export interface SyncRequest {
  user: string;
  device: string;
  ops: Op[];
  cursors: Record<string, number>;
}

export type Rejection = "" | "invalid" | "forbidden" | "conflict";

export interface SyncResponse {
  results: Rejection[];
  scopes: (Scope & { reset: boolean })[];
  changes: Entity[];
  more: boolean;
  now: number;
}

/** Goes up if older versions of an app can't make sense of a file anymore. They then say so. */
export const FILE_VERSION = 1;

/** An entity in a file. */
export interface Saved {
  id: string;
  type: string;
  scope: string;
  /** Without those that have their default value. */
  fields: Fields;
}

/**
 * What an app saves as a file, and what a program gets with a backup token.
 * Programs and older versions of the apps read `entities`, so it stays where
 * it is. Files from before 2027 don't have the other two.
 */
export interface SavedFile {
  /** The app's id. */
  app: string;
  version: number;
  entities: Saved[];
  /** The photos and other files that the entities refer to, in an app that has them. See transfer.ts for where they are. */
  uploads?: { id: string; type: string; size: number }[];
}
