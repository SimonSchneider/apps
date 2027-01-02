// What agents can do in an app. Its tools run the web app's own code on the
// server: they get the same Store that its screens have, with everything the
// user can see in it. So an agent's answers are those of the screens, and what
// it changes goes the way that a device's edits go.
import { Clock, newDeviceId } from "../web/platform/sync/clock.ts";
import type { Op } from "../web/platform/sync/protocol.ts";
import { Store as Data } from "../web/platform/sync/store.ts";
import { first } from "./database.ts";
import type { Server } from "./app.ts";
import type { Body } from "./http.ts";
import { Problem, type ToolInfo } from "./mcp.ts";

export interface Use {
  /** As the web app has it. Edits to it are saved after the tool, all or none of them. */
  data: Data;
  /** What the user is called. */
  name: string;
  /** For what isn't an edit. */
  server: Server;
  /** Has edits not be saved, for when the agent only wants to know what would happen. */
  discard(): void;
}

export interface Tool extends ToolInfo {
  call(use: Use, args: never): unknown;
}

export interface Tools {
  /** What the agent should know before it starts. */
  instructions: string;
  list: Tool[];
}

/** Runs a tool for a user. Returns its answer, and who should sync. */
export async function useTool(server: Server, app: string, user: string, tool: Tool, args: Body): Promise<{ answer: unknown; affected: string[] }> {
  const { store } = server;
  const ops: Op[] = [];
  const { scopes, changes } = store.everything(user);
  const snapshot = { entities: changes, scopes, outbox: [], clockOffset: 0 };
  const kept = {
    app: { name: app, version: 1, schema: store.schema },
    load: async () => snapshot,
    addOps: async (more: Op[]) => void ops.push(...more),
    applyUpdate: async () => {},
  };
  const data = await Data.open(user, kept, undefined, new Clock(newDeviceId(), store.now));
  const { name } = first<{ name: string }>(store.db, "SELECT name FROM users WHERE id = ?", user)!;
  let keep = true;
  const answer = await tool.call({ data, name, server, discard: () => (keep = false) }, args as never);
  await data.saved();
  if (!keep || ops.length === 0) return { answer, affected: [] };
  if (tool.readOnly) throw new Error(`${tool.name} says that it's read-only, but it made edits`);
  const affected = store.transaction(() => {
    const done = store.edit(user, ops);
    const why = done.results.find(Boolean);
    if (why === "forbidden") throw new Problem("The user may see this, but not change it. Nothing was saved.");
    if (why) throw new Problem(`The change isn't possible (${why}). Nothing was saved.`);
    return done.affected;
  });
  return { answer, affected };
}
