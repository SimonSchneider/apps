// Sends the same random edits to the Go and the TypeScript server, and compares
// what they answer and what they end up with. It's for as long as there are
// both: node tests/server/compare.ts [how many] [seed]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Entity, Fields, Json, Op } from "../../web/platform/sync/protocol.ts";

const [count = "10000", seed = `${Date.now() % 1e6}`, out] = process.argv.slice(2);

if (!out) {
  const folder = mkdtempSync(join(tmpdir(), "compare-"));
  const start = `${Date.now() - 3600_000}`;
  const [go, ts] = ["go", "node"].map((runtime) => {
    const file = join(folder, runtime);
    execFileSync(process.execPath, [import.meta.filename, count, seed, file], { env: { ...process.env, E2E_RUNTIME: runtime, START: start }, stdio: ["ignore", "ignore", "inherit"] });
    return JSON.parse(readFileSync(file, "utf8")) as Outcome;
  });
  rmSync(folder, { recursive: true });
  const tally: Record<string, number> = {};
  for (const r of go!.results) tally[r || "accepted"] = (tally[r || "accepted"] ?? 0) + 1;
  const differing = go!.results.findIndex((r, i) => r !== ts!.results[i]);
  assert.equal(differing, -1, `seed ${seed}: edit ${differing} was answered "${go!.results[differing]}" by Go and "${ts!.results[differing]}" by TypeScript: ${JSON.stringify(go!.ops[differing])}`);
  assert.deepEqual(ts!.entities, go!.entities, `seed ${seed}`);
  assert.deepEqual(ts!.overwritten, go!.overwritten, `seed ${seed}`);
  console.log(`seed ${seed}: the same answers to ${go!.results.length} edits`, tally, `and the same ${go!.entities.length} entities, with ${go!.overwritten.length} overwritten values`);
} else await run(Number(count), Number(seed), out);

interface Outcome {
  ops: Op[];
  results: string[];
  entities: Entity[];
  overwritten: string[];
}

async function run(count: number, seed: number, out: string): Promise<void> {
  const { Device, Server } = await import("./server.ts");
  const random = () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (n: number) => Math.floor(random() * n);
  const pick = <T>(some: readonly T[]): T => some[upTo(some.length)]!;
  const chance = (p: number) => random() < p;

  const words = ["2 dl", "300 g", "milk", "Mjölk", "1,5", "½", "lök", "3 st", "🥕", "finely", "chopped.", "Boil it.", "Then", "the", "rest", "e\u0301", "\u00a0", "x".repeat(60)];
  const amounts = ["", "2", "3 st", "300 g", "1,5 dl", "0.5 dl", "2 dl", "1 kg + 2 st", "a few", "300 g + 1 dl", "1e3", "0"];
  const line = (sep = " ") => Array.from({ length: upTo(7) }, () => pick(words)).join(sep);
  const change = (text: string) => {
    const parts = text.split(" ");
    const at = upTo(parts.length + 1);
    parts.splice(at, chance(0.5) ? 1 : 0, ...(chance(0.7) ? [pick(words)] : []));
    return parts.join(" ");
  };
  const kinds: Record<string, Record<string, (before: string) => Json>> = {
    listItem: { name: change, checked: () => chance(0.5), createdAt: () => pick([1, 2.5, -3, 1e15, null]), quantity: () => pick(amounts), shop: () => pick(["shop-0001", "", null]) },
    recipe: { title: change, servings: () => pick([2, 4, 4.5, null]), notes: (b) => (chance(0.5) ? `${b}\n${line()}` : chance(0.5) ? `${line()}\r\n${b}` : change(b)) },
    ingredient: { recipe: () => pick(["recipe-01", "recipe-02"]), text: change, quantity: () => upTo(9), name: () => pick(words), preparation: change },
    step: { recipe: () => pick(["recipe-01", "recipe-02"]), text: (b) => (chance(0.5) ? `${b} ${line()}.` : change(b)) },
  };
  const scopeOf = (type: string) => (type === "listItem" ? "list-0001" : "book-0001");
  const broken: Fields[] = [{}, { name: 1 }, { nope: "x" }, { constructor: 1 }, { deleted: "yes" }, { checked: "true" }, { text: "x".repeat(501) }, { title: "å".repeat(201) }, { shop: 3 }];

  const start = Number(process.env["START"]);
  let now = start;
  const stamp = () => `${(now + upTo(4000) - 2000).toString(16).padStart(12, "0")}${upTo(3).toString(16).padStart(4, "0")}-device0${upTo(3)}`;
  /** What each field has been, for what an edit started from. */
  const past = new Map<string, Json[]>();
  const sent: Op[] = [];
  const next = (): Op => {
    now += 100;
    if (chance(0.03) && sent.length > 0) return pick(sent); // the same again
    const type = pick(Object.keys(kinds));
    const id = type === "recipe" ? `recipe-0${1 + upTo(3)}` : `${type}-${upTo(25) + 1000}`;
    const op: Op = { type, id, scope: scopeOf(type), stamp: stamp(), fields: {} };
    if (chance(0.02)) return { ...op, fields: pick(broken) };
    if (chance(0.02)) return { ...op, ...pick<Partial<Op>>([{ scope: "list-0001" }, { scope: "nowhere-1" }, { id: "short" }, { stamp: "now" }, { type: "nope" }, { type: "constructor" }, { id: op.scope }]), fields: { name: "x" } };
    const was: Fields = {};
    for (const [name, make] of Object.entries(kinds[type]!)) {
      if (!chance(0.45)) continue;
      const known = past.get(id + name) ?? [];
      const before = known.length === 0 ? "" : chance(0.6) ? known.at(-1)! : pick(known);
      const value = chance(0.03) ? null : make(typeof before === "string" ? before : "");
      op.fields[name] = value;
      if (chance(0.8)) was[name] = chance(0.05) ? null : before;
      if (typeof value !== "string" || value.length < 400) past.set(id + name, [...known, value].slice(-6));
      if (name === "quantity" && type === "listItem" && chance(0.5)) op[chance(0.5) ? "add" : "take"] = { quantity: pick(amounts) };
    }
    if (chance(0.08)) op.fields["deleted"] = chance(0.5);
    if (Object.keys(op.fields).length === 0) op.fields["deleted"] = false;
    if (Object.keys(was).length > 0) {
      // Only text has a default that's text.
      for (const name of Object.keys(was)) if (was[name] === "" && ["servings", "createdAt", "checked"].includes(name)) was[name] = null;
      if (type !== "listItem" || typeof was["checked"] !== "string") op.was = was;
    }
    sent.push(op);
    return op;
  };

  const server = await Server.start();
  const device = new Device(await server.login("Anna"));
  const root = (type: string, id: string): Op => ({ type, id, scope: id, stamp: `${start.toString(16).padStart(12, "0")}0000-device00`, fields: { name: type }, create: true });
  await device.push(root("list", "list-0001"), root("book", "book-0001"));
  const outcome: Outcome = { ops: [], results: [], entities: [], overwritten: [] };
  while (outcome.ops.length < count) {
    const ops = Array.from({ length: Math.min(50, count - outcome.ops.length) }, next);
    outcome.ops.push(...ops);
    outcome.results.push(...(await device.sync(...ops)));
  }
  const fresh = device.another();
  await fresh.sync();
  // The server gives lost values an id and a time of its own.
  const all = [...fresh.entities.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  outcome.entities = all.filter((e) => e.type !== "overwritten");
  outcome.overwritten = all.filter((e) => e.type === "overwritten").map(({ scope, fields: { at: _, ...fields } }) => JSON.stringify([scope, Object.entries(fields).sort()])).sort();
  writeFileSync(out, JSON.stringify(outcome));
  await server.stop();
  process.exit();
}
