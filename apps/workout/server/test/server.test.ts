import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openFile } from "../../../../server/sqlite.ts";
import { DAY } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";

test("a backup is a file that can be imported", async () => {
  const sam = new Person(app, start(app), "Sam");
  assert.deepEqual(await sam.backup(), { app: "workout", version: 1, records: [] });
  const log = `log_${sam.id}`;
  await sam.sync(
    { ...sam.write("log", log, log, { createdAt: 1 }), stamp: "0197a0b1c2d30000-testtest" },
    { ...sam.write("exercise", log, `${log}_xfc609f35254d14cb`, { key: "ex-squat", name: "Squat", deleted: true }), stamp: "0197a0b1c2d30001-testtest" },
  );
  assert.deepEqual(await sam.backup(), { app: "workout", version: 1, records: [{ deleted: true, id: "ex-squat", name: "Squat", type: "exercise", updatedAt: 1750747693779 }] });
});

// Phones may still run the app from before. An answer with records, or 404 or
// 405, would have it take its changes for sent, or give up on sending them.
test("the previous app keeps its changes", async () => {
  const server = start(app);
  const [sam, anyone] = [new Person(app, server, "Sam"), new Person(app, server)];
  const old = { scope: "abc.1", cursor: 5, records: [{ id: "ex-squat", type: "exercise", updatedAt: 1 }] };
  assert.deepEqual(Object.keys(await sam.call<object>("POST", "/api/sync", 409, old)), ["error"]);
  await anyone.call("POST", "/api/sync", 401, old);
  for (const [from, to] of [["/auth/account", "/account"], ["/auth/login", "/signin"]] as const) {
    const res = await anyone.request("GET", from);
    assert.deepEqual([res.status, res.headers.get("Location")], [302, to]);
  }
  // Its service worker would keep the wrong answer for these.
  for (const path of ["/src/app.js", "/dashboard.css"]) await anyone.call("GET", path, 404);
});

test("people stay signed in for a year, unless a setting says otherwise", () => {
  assert.equal(start(app).config.sessionTtl, 365 * DAY);
  assert.equal(start(app, { SESSION_TTL: "24h" }).config.sessionTtl, DAY);
});

// Older versions of the server moved what was stored before there were entities.
// All databases in use have been moved.
test("a database from before is left alone", () => {
  const folder = mkdtempSync(join(tmpdir(), "workout-"));
  try {
    const file = join(folder, "before.db");
    openFile(file).script("PRAGMA foreign_keys = OFF;" + readFileSync(new URL("../../testdata/before.sql", import.meta.url), "utf8"));
    assert.throws(() => start(app, {}, { file }), /already exists/);
    assert.deepEqual(openFile(file).all("SELECT count(*) AS n FROM records").map((r) => r["n"]), [9]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
