// Runs an app on Cloudflare, or in its runtime, workerd, on another computer. One
// Durable Object holds the database and answers all requests.
import { DurableObject } from "cloudflare:workers";
import { Server, type App, type Built } from "./app.ts";
import { prefixOf, readConfig, recover, type Settings } from "./config.ts";
import type { Database, Row, Value } from "./database.ts";
import { fetchFromWorker } from "./outside.ts";
import { DAY, HOUR, MINUTE } from "./store.ts";
import type { Bytes } from "./uploads.ts";

/** What a Worker exports: who gets the requests, and the object's class, which has to keep its name. */
export function worker(app: App, built: Built) {
  const binding = prefixOf(app.id);

  class AppObject extends DurableObject<Settings> {
    private server: Promise<Server> | undefined;
    /** Whether there's work that shouldn't wait for the next alarm. */
    private asked = false;
    private working = false;

    override async fetch(request: Request): Promise<Response> {
      let server: Server;
      try {
        server = await this.running(new URL(request.url));
      } catch (err) {
        console.error(err);
        return new Response("The app couldn't start. The Worker's logs say why.\n", { status: 500 });
      }
      return server.handle(request);
    }

    /** Does some work in the background, and sets the alarm for the next time. In between, the object can sleep, which costs nothing. */
    override async alarm(): Promise<void> {
      const { storage } = this.ctx;
      await storage.setAlarm(Date.now() + HOUR); // in case this one fails
      const { work } = await this.running();
      if (!work) return;
      this.working = true;
      this.asked = false;
      try {
        if (Date.now() - ((await storage.get<number>("tidied")) ?? 0) > DAY) {
          await work.tidy?.();
          await storage.put("tidied", Date.now());
        }
        const wait = await work.step();
        await storage.setAlarm(Date.now() + (this.asked ? 0 : wait));
      } catch (err) {
        console.error("work in the background failed", err);
      }
      this.working = false;
    }

    /** opened is the address that somebody opened. */
    private running(opened?: URL): Promise<Server> {
      // The next request tries again if it can't start.
      this.server ??= this.start(opened).catch((err) => {
        this.server = undefined;
        throw err;
      });
      return this.server;
    }

    /** Starts with the settings that there are, and defaults that make sense here. */
    private async start(opened?: URL): Promise<Server> {
      const settings = { ...this.env };
      const name = (setting: string) => `${binding}_${setting}`;
      settings[name("URL")] ||= await this.address(opened);
      const config = readConfig(app, settings);
      // At home, the provider can be in the same network. Nothing else there is open to the server.
      const network = (this.env as { LOGIN_NETWORK?: { fetch: typeof fetch } }).LOGIN_NETWORK;
      if (network) config.fetchProvider = (...request) => network.fetch(...request);
      await this.markBackup();
      const server = new Server(app, built, config, open(this.ctx.storage), fetchFromWorker, bytesIn((this.env as Record<string, R2Bucket | Fetcher | undefined>)[name("FILES")]));
      if (server.work) {
        server.wake = () => {
          this.asked = true;
          if (!this.working) this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now()));
        };
        if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + MINUTE);
      }
      const who = settings[name("RECOVER")];
      if (who) {
        // There's no command line, but only the owner can read the logs.
        try {
          console.log(recover(config, server.store, who));
        } catch (err) {
          console.error(name("RECOVER"), err);
        }
      }
      return server;
    }

    /**
     * Notes what the database was like before this server first used it.
     * Cloudflare can take it back to there for 30 days. See docs/framework.md.
     */
    private async markBackup(): Promise<void> {
      const { storage } = this.ctx;
      if (await storage.get("before-typescript")) return;
      let bookmark = "none"; // other computers don't have them
      try {
        bookmark = (await storage.getCurrentBookmark?.()) ?? bookmark;
      } catch (err) {
        console.warn("no bookmark of the database", String(err));
      }
      await storage.put("before-typescript", bookmark);
      if (/[1-9]/.test(bookmark)) console.log("before the TypeScript server, the database was at", bookmark);
    }

    /** Without a setting, it's the first address that somebody opened. That's kept, as passkeys belong to an address. */
    private async address(opened?: URL): Promise<string | undefined> {
      const known = await this.ctx.storage.get<string>("address");
      if (known || !opened) return known;
      if (opened.hostname !== "localhost") opened.protocol = "https:";
      await this.ctx.storage.put("address", opened.origin);
      return opened.origin;
    }
  }

  return {
    AppObject,
    handler: {
      fetch(request: Request, env: Record<string, DurableObjectNamespace>): Promise<Response> {
        const objects = env[binding]!;
        return objects.get(objects.idFromName("main")).fetch(request);
      },
    },
  };
}

/**
 * Where files go: the binding <APP>_FILES. On Cloudflare that's a bucket in
 * R2. At home it's a folder, which workerd serves over HTTP. Without either,
 * the app takes no files.
 */
function bytesIn(binding: R2Bucket | Fetcher | undefined): Bytes | undefined {
  if (!binding) return undefined;
  // A bucket has no fetch. A service seems to have anything one asks for, so it can't be told by what it lacks.
  if (!("fetch" in binding)) {
    return {
      put: async (id, data) => void (await binding.put(id, data)),
      get: async (id) => (await binding.get(id))?.body,
      delete: (id) => binding.delete(id),
    };
  }
  const ask = async (method: string, id: string, body?: Uint8Array<ArrayBuffer>): Promise<Response> => {
    const res = await binding.fetch(`http://files/${id}`, { method, ...(body && { body }) });
    if (!res.ok && res.status !== 404) throw new Error(`the folder for files answered ${res.status}`);
    return res;
  };
  return {
    put: async (id, data) => void (await ask("PUT", id, data as Uint8Array<ArrayBuffer>)),
    get: async (id) => (await ask("GET", id).then((res) => (res.ok ? res.body : res.body?.cancel().then(() => null)))) ?? undefined,
    delete: async (id) => void (await ask("DELETE", id)),
  };
}

function open(storage: DurableObjectStorage): Database {
  const { sql } = storage;
  sql.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT");
  const all = <T = Row>(query: string, ...values: Value[]): T[] => {
    const rows = sql.exec(query, ...values.map((v) => (typeof v === "boolean" ? Number(v) : v))).toArray();
    for (const row of rows) for (const [name, v] of Object.entries(row)) if (v instanceof ArrayBuffer) (row as Row)[name] = new Uint8Array(v);
    return rows as T[];
  };
  return {
    all,
    script: (text) => void (text && sql.exec(text)),
    transaction: (f) => storage.transactionSync(f),
    get version() {
      return all<{ version: number | null }>("SELECT max(version) AS version FROM schema_version")[0]?.version ?? 0;
    },
    set version(version: number) {
      all("INSERT INTO schema_version (version) VALUES (?)", version);
    },
  };
}
