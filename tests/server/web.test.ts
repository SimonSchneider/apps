// What a browser does with a web app that has a Web Worker and a part that it
// loads late, served by the real server: the small one in the folder `page`,
// built as apps are.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, test } from "node:test";
import { chromium } from "@playwright/test";
import type { Question } from "./page/web/src/worker.ts";
import { Server, worker } from "./server.ts";

const repository = join(import.meta.dirname, "../..");

/** Builds the web app as this version, and returns its files by name. */
function build(version: number): Record<string, string> {
  const folder = mkdtempSync(join(tmpdir(), "server-test-page-"));
  try {
    const app = join(folder, "page");
    cpSync(join(import.meta.dirname, "page"), app, { recursive: true });
    for (const source of [join(app, "web/src/worker.ts"), join(app, "web/src/later.ts")]) {
      writeFileSync(source, readFileSync(source, "utf8").replace("VERSION = 1", `VERSION = ${version}`));
    }
    // It isn't in the repository there, so it's shown where the packages are.
    symlinkSync(join(repository, "node_modules"), join(folder, "node_modules"));
    execFileSync(process.execPath, [join(repository, "web/platform/build.mjs"), app], { stdio: "inherit" });
    const dist = join(app, "web/dist");
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith(".map"));
    return Object.fromEntries(files.map((f) => join(f.parentPath, f.name)).map((path) => [relative(dist, path), readFileSync(path, "utf8")]));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const server = await Server.start();
// The tests in Node also run where there's no browser. Those of the version for Cloudflare Workers never do.
const browser = await chromium.launch().catch((err: unknown) => {
  if (worker) throw err;
  return undefined;
});
after(() => browser?.close());

test("a page's worker and the part it loads late work offline too, and stay its own when a new version arrives", { skip: !browser && "there's no browser: npx playwright install chromium" }, async () => {
  const [first, second, third] = [build(1), build(2), build(3)];
  const release = (files: Record<string, string>) => server.browser().call("PUT", "/test/web", 204, files);
  const script = Object.keys(first).find((name) => name.startsWith("assets/worker-"))!;
  assert.notEqual(Object.keys(second).find((name) => name.startsWith("assets/worker-")), script);
  assert.ok(first["sw.js"]!.includes(`"/${script}"`), "the service worker doesn't keep the worker's script");
  const late = Object.keys(first).find((name) => name.startsWith("assets/later-"))!;
  assert.ok(first["sw.js"]!.includes(`"/${late}"`), "the service worker doesn't keep the part that's loaded late");
  assert.ok(!first["index.html"]!.includes("later-"), "the page starts with the part that's loaded late");

  await release(first);
  const context = await browser!.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (err) => errors.push(err.message));
  const ask = (question: Question) => page.evaluate((q) => window.ask(q), question);
  /** Waits until the page's service worker is the one of the version that was released. */
  const arrived = () =>
    page.evaluate(async () => {
      const changed = new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
      await (await navigator.serviceWorker.ready).update();
      await changed;
    });
  const counted = (version: number) => ({ answers: [{ counted: 1 }, { counted: 2 }, { counted: 3 }, { version, sum: 6 }], finished: true, late: 0 });

  await page.goto(server.url);
  assert.deepEqual(await ask({ to: 3 }), counted(1));
  assert.deepEqual(await ask({ to: 3, fail: true }), { answers: [], finished: "it can't count", late: 0 });
  const cancelled = await ask({ to: 0, forever: true });
  assert.deepEqual([cancelled.answers.length, cancelled.finished, cancelled.late], [1, false, 0]);

  // Offline, the page and its worker come from what the service worker kept.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  assert.deepEqual(await ask({ to: 3 }), counted(1));
  assert.equal(await page.evaluate(() => window.later()), 1);

  // A new version arrives while the page is open. The server and the service
  // worker then only have the new worker, but the page still runs its own.
  await context.setOffline(false);
  await release(second);
  await arrived();
  // The browser itself may have kept the old one too, but that's up to the browser.
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  assert.equal(await page.evaluate(async (path) => (await fetch(path)).status, `/${script}`), 404);
  errors.length = 0; // the browser logs that
  assert.deepEqual(await ask({ to: 3 }), counted(1));
  await context.setOffline(true);
  assert.deepEqual(await ask({ to: 3 }), counted(1));
  // The part that it had loaded is still the page's own.
  assert.equal(await page.evaluate(() => window.later()), 1);

  // Loaded again, it is the new version, with the new worker.
  await page.reload();
  assert.deepEqual(await ask({ to: 3 }), counted(2));
  assert.deepEqual(errors, []);

  // A part that the page hadn't loaded when the next version arrives is gone.
  // The page then loads again as that version, which has its own.
  await context.setOffline(false);
  await release(third);
  await arrived();
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  const again = page.waitForEvent("load");
  await page.evaluate(() => void window.later().catch(() => {}));
  await again;
  assert.equal(await page.evaluate(() => window.later()), 3);
  assert.deepEqual(await ask({ to: 3 }), counted(3));
  await context.close();
});
