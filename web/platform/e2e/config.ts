import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/** The tests start in the app's folder, see tools/app.mk. */
export const app = basename(process.cwd());
const prefix = app.toUpperCase().replaceAll("-", "_");

// Every app has ports of its own, so that their tests can run at the same time.
const port = 8100 + 10 * readdirSync("..").sort().indexOf(app);
const loginUrl = `http://localhost:${port + 1}`;

/** The server that most tests use, with a login provider. */
export const providerUrl = `http://localhost:${port}`;
/** Another server, where people sign in with passkeys only. */
export const passkeysUrl = `http://localhost:${port + 2}`;
export const setupCode = "setup-code-for-tests";

const worker = !!process.env["E2E_WORKER"];
/** Set to "node" for the TypeScript server, where the app has one. */
const runtime = process.env["E2E_RUNTIME"] ?? "go";

/** The binary, or the version for Cloudflare Workers, with a fresh database. */
function server(url: string, settings: Record<string, string>) {
  const data = mkdtempSync(join(tmpdir(), `${app}-e2e-`));
  const { host, port } = new URL(url);
  const named = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).map(([name, value]) => [`${prefix}_${name}`, value]));
  const ready = `${url}/healthz`;
  if (!worker) {
    return { url: ready, cwd: "..", command: runtime === "go" ? `bin/${app}` : `${runtime} dist/server.js`, env: named({ PASSKEYS: "on", ...settings, URL: url, ADDR: host, DB: join(data, "test.db") }) };
  }
  // It finds out its address by itself, and that it needs passkeys.
  const vars = Object.entries(named(settings)).map(([name, value]) => `--var ${name}:${value}`);
  return {
    url: ready,
    cwd: runtime === "go" ? "../cloudflare" : "../server",
    command: `../../../node_modules/.bin/wrangler dev --port ${port} --inspector-port 0 --persist-to ${data} --show-interactive-dev-session=false ${vars.join(" ")}`,
  };
}

/**
 * Tests run against the real thing, which `make e2e` and `make e2e-worker` build
 * first. An app may add settings, by their names without its own.
 */
export const config = (settings: Record<string, string> = {}) =>
  defineConfig({
    testDir: join(process.cwd(), "e2e"),
    fullyParallel: true,
    // Tests mostly wait, so on GitHub's small machines one per core is fine.
    ...(process.env["CI"] && { workers: "100%" }),
    forbidOnly: !!process.env["CI"],
    reporter: "list",
    outputDir: join(process.cwd(), "test-results"),
    use: { ...devices["Pixel 7"], baseURL: providerUrl, trace: "retain-on-failure" },
    webServer: [
      { command: `go run ../../tools/devoidc -addr ${new URL(loginUrl).host} -client ${app}`, cwd: "..", url: `${loginUrl}/jwks` },
      server(providerUrl, { ...settings, PASSKEYS: "off", OIDC_ISSUER: loginUrl, OIDC_CLIENT_ID: app, OIDC_CLIENT_SECRET: "dev-secret" }),
      server(passkeysUrl, { ...settings, SETUP_CODE: setupCode }),
    ],
  });
