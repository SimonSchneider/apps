// What the server offers besides the shared parts.
import { api as shared, call, id, type Sharing as SharingOfAll } from "platform/api.ts";
import type { Role } from "platform/sync/protocol.ts";
import { HttpError } from "platform/sync/syncer.ts";
import type { Branch, BranchOffers } from "./offers/offers.ts";
import type { KnownPrices } from "./offers/regular.ts";

export * from "platform/api.ts";

/** A program that may read and change the user's recipes. */
export interface Agent {
  id: string;
  name: string;
  createdAt: number;
  usedAt: number;
}

/** A program that asks to do that. */
export interface AgentRequest {
  name: string;
  /** Where the answer goes. */
  host: string;
  /** It runs on this computer. */
  local: boolean;
  /** Where to go to say no. */
  deny: string;
  /** The name of who would allow it. */
  user: string;
}

export interface Sharing extends SharingOfAll {
  households: { id: string; name: string; role: Role }[];
}

/** A recipe as a website describes it. */
export interface WebRecipe {
  title: string;
  description: string;
  servings: string;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: string[];
  steps: { text: string; heading: boolean }[];
  tags: string[];
  nutrition: string;
  sourceName: string;
  sourceUrl: string;
  photoUrl: string;
}

/** Like call, for photos instead of JSON. */
async function callPhoto(method: string, path: string, body?: BodyInit, type?: string): Promise<Blob> {
  const res = await fetch(path, { method, signal: AbortSignal.timeout(60_000), body: body ?? null, ...(type && { headers: { "Content-Type": type } }) });
  if (!res.ok) throw new HttpError(res.status, `${method} ${path}: ${res.status}`);
  return res.blob();
}

export const api = {
  ...shared,
  sharing: shared.sharing as (scope: string, signal?: AbortSignal) => Promise<Sharing>,
  agents: () => call<Agent[]>("GET", "/api/agents"),
  removeAgent: (agent: string) => call<void>("DELETE", `/api/agents/${id(agent)}`),
  /** The query is that of the address where the agent sent the user. */
  agentRequest: (query: string) => call<AgentRequest>("GET", `/api/agents/request${query}`),
  allowAgent: (query: string) => call<{ redirect: string }>("POST", `/api/agents/request${query}`),

  shareWithHousehold: (scope: string, household: string, role: Role) =>
    call<void>("PUT", `/api/scopes/${id(scope)}/households/${id(household)}`, { role }),
  unshareWithHousehold: (scope: string, household: string) =>
    call<void>("DELETE", `/api/scopes/${id(scope)}/households/${id(household)}`),

  importRecipe: (url: string) => call<WebRecipe>("POST", "/api/import", { url }),

  /** Refused with 404 for chains whose offers the server can't read. */
  branches: (chain: string) => call<Branch[]>("GET", `/api/chains/${id(chain)}/branches`),
  branchOffers: (chain: string, branch: string) => call<BranchOffers>("GET", `/api/chains/${id(chain)}/branches/${id(branch)}/offers`),
  prices: (names: string[]) => call<Record<string, KnownPrices>>("GET", `/api/prices?${new URLSearchParams(names.map((n) => ["name", n]))}`),
  getPhoto: (photo: string) => callPhoto("GET", `/api/photos/${id(photo)}`),
  putPhoto: async (photo: string, data: Blob) => void (await callPhoto("PUT", `/api/photos/${id(photo)}`, data, data.type)),
  importPhoto: (url: string) => callPhoto("POST", "/api/import/photo", JSON.stringify({ url }), "application/json"),
};

/** Explains a failed call to the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.status === 401) return "Sign in again to do this.";
    if (err.status === 403) return "Only owners can do this.";
    if (err.status === 404) return "This no longer exists, or you no longer have access.";
    if (err.status === 409) return "There has to be at least one owner.";
    if (err.status === 422) return err.message; // written for the user
    return "Something went wrong on the server. Try again in a moment.";
  }
  return "This needs a connection to the server. Try again when you’re online.";
}
