// The parts of the server's API that need a connection, as server/app.ts has them.
// Apps add their own in their api.ts.
import type { Role, SyncRequest, SyncResponse } from "./sync/protocol.ts";
import { HttpError } from "./sync/syncer.ts";

export interface User {
  id: string;
  name: string;
  email: string;
}

/** How people can sign in on this server. */
export interface SignInOptions {
  provider: boolean;
  passkeys: boolean;
  /** Nobody has an account yet. */
  setup: boolean;
  /** AI assistants can use the app for someone. Only the TypeScript server says so. */
  agents?: boolean;
}

export interface Passkey {
  id: string;
  name: string;
  createdAt: number;
  usedAt: number;
}

/** Something for a passkey to sign. */
export interface Challenge {
  challenge: string;
  site: string;
  /** For a new passkey. */
  user?: User;
  known?: string[];
}

/** What entitles someone to a new passkey, unless they're signed in. */
export type Entitlement = { setup: string; name: string } | { invite: string; name: string } | { link: string } | Record<string, never>;

export interface Sharing {
  members: { id: string; name: string; role: Role }[];
  invites: { id: string; role: Role; expiresAt: number }[];
}

/** Lets a program download everything the user can see. */
export interface BackupToken {
  id: string;
  createdAt: number;
  usedAt: number | null;
}

/** A program that the user let in, such as an AI assistant. */
export interface Agent {
  id: string;
  name: string;
  createdAt: number;
  /** When it last renewed its access. */
  usedAt: number;
}

/** What a program asks for. */
export interface AgentRequest {
  name: string;
  /** Where the answer goes. */
  host: string;
  /** It's on the user's own computer. */
  local: boolean;
  /** Where to go if they say no. */
  deny: string;
  /** Whom it would act for. */
  user: string;
}

/** What deleting the account takes, and does. */
export interface LeavingAccount {
  /** They signed in just now. Otherwise they have to again. */
  recent: boolean;
  /** What someone else takes over, as the user is its only owner. */
  handovers: { type: string; name: string; to: string }[];
}

export interface InvitePreview {
  /** Empty for an invitation to an account only. */
  scope: string;
  type: string;
  name: string;
  role: Role;
  invitedBy: string;
}

/** Calls the server. Fails with an HttpError if it answers with one, and with something else if there's no answer. */
export async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(30_000);
  const init: RequestInit = { method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(path, init);
  const text = await res.text();
  // A proxy in front of the server may answer with something else than JSON.
  const isJson = res.headers.get("Content-Type")?.startsWith("application/json") ?? false;
  const data = isJson ? JSON.parse(text) : undefined;
  if (!res.ok) throw new HttpError(res.status, data?.error ?? `${method} ${path}: ${res.status}`);
  if (res.status !== 204 && !isJson) throw new HttpError(502, `${method} ${path}: the answer isn't JSON`);
  return data as T;
}

/** Like call, for a file instead of JSON. */
export async function callFile(method: string, path: string, body?: BodyInit, type?: string): Promise<Blob> {
  const res = await fetch(path, { method, signal: AbortSignal.timeout(60_000), body: body ?? null, ...(type && { headers: { "Content-Type": type } }) });
  if (!res.ok) throw new HttpError(res.status, `${method} ${path}: ${res.status}`);
  return res.blob();
}

/** Part of an address. */
export const id = encodeURIComponent;

/** What every app's server offers. */
export const api = {
  me: () => call<User>("GET", "/api/me"),
  sync: (req: SyncRequest) => call<SyncResponse>("POST", "/api/sync", req),
  signOutOthers: () => call<void>("DELETE", "/auth/sessions"),
  account: () => call<LeavingAccount>("GET", "/api/account"),
  /** Names the user, in case someone else is signed in by now. */
  deleteAccount: (user: string) => call<void>("DELETE", "/api/account", { user }),
  logout: () => call<void>("POST", "/auth/logout"),

  signInOptions: () => call<SignInOptions>("GET", "/auth/options"),
  signInChallenge: () => call<Challenge>("POST", "/auth/passkeys/signin/challenge"),
  signIn: (answer: unknown) => call<User>("POST", "/auth/passkeys/signin", answer),
  passkeyChallenge: (by: Entitlement) => call<Challenge>("POST", "/auth/passkeys/challenge", by),
  addPasskey: (answer: unknown) => call<{ user: User; scope?: string; type?: string }>("POST", "/auth/passkeys", answer),
  passkeys: () => call<Passkey[]>("GET", "/auth/passkeys"),
  removePasskey: (passkey: string) => call<void>("DELETE", `/auth/passkeys/${id(passkey)}`),
  createPasskeyLink: () => call<{ token: string }>("POST", "/auth/links"),
  previewPasskeyLink: (token: string) => call<{ name: string }>("GET", `/auth/links/${id(token)}`),
  /** Like previewInvite, for someone who isn't signed in. */
  previewInviteToNewcomer: (token: string) => call<InvitePreview>("GET", `/auth/invites/${id(token)}`),

  sharing: (scope: string, signal?: AbortSignal) => call<Sharing>("GET", `/api/scopes/${id(scope)}/sharing`, undefined, signal),
  createInvite: (scope: string, role: Role) => call<{ token: string }>("POST", `/api/scopes/${id(scope)}/invites`, { role }),
  deleteInvite: (scope: string, invite: string) => call<void>("DELETE", `/api/scopes/${id(scope)}/invites/${id(invite)}`),
  setMemberRole: (scope: string, member: string, role: Role) =>
    call<void>("PUT", `/api/scopes/${id(scope)}/members/${id(member)}`, { role }),
  removeMember: (scope: string, member: string) => call<void>("DELETE", `/api/scopes/${id(scope)}/members/${id(member)}`),
  backupTokens: () => call<BackupToken[]>("GET", "/api/backup/tokens"),
  createBackupToken: () => call<{ token: string }>("POST", "/api/backup/tokens"),
  removeBackupToken: (token: string) => call<void>("DELETE", `/api/backup/tokens/${id(token)}`),

  agents: () => call<Agent[]>("GET", "/api/agents"),
  removeAgent: (agent: string) => call<void>("DELETE", `/api/agents/${id(agent)}`),
  /** The query is that of the address where the agent sent the user. */
  agentRequest: (query: string) => call<AgentRequest>("GET", `/api/agents/request${query}`),
  allowAgent: (query: string) => call<{ redirect: string }>("POST", `/api/agents/request${query}`),

  /** Photos and other files, in an app that takes them. */
  getUpload: (upload: string) => callFile("GET", `/api/uploads/${id(upload)}`),
  putUpload: async (upload: string, data: Blob) => void (await callFile("PUT", `/api/uploads/${id(upload)}`, data, data.type)),

  /** Invites someone to an account and nothing else, in apps that don't share anything. */
  createAccountInvite: () => call<{ token: string }>("POST", "/api/invites"),
  previewInvite: (token: string) => call<InvitePreview>("GET", `/api/invites/${id(token)}`),
  acceptInvite: (token: string) => call<InvitePreview>("POST", `/api/invites/${id(token)}/accept`),
};

/** The screen where people sign in, in whichever way the server offers. */
export function loginUrl(returnTo = location.pathname + location.search): string {
  return `/signin?return=${encodeURIComponent(returnTo)}`;
}

/** Signs in through the login provider. */
export function providerUrl(returnTo: string): string {
  return `/auth/login?return=${encodeURIComponent(returnTo)}`;
}

/** Where to go after signing in. Only paths of this site, as the address may come from anyone. */
export function safeReturn(path: string | null, origin: string): string {
  try {
    const url = new URL(path ?? "/", origin);
    // "/.//evil.example" is a path here, but becomes "//evil.example", which isn't.
    if (url.origin === origin && !url.pathname.startsWith("//") && url.pathname !== "/signin") return url.pathname + url.search;
  } catch {
    // not an address
  }
  return "/";
}
