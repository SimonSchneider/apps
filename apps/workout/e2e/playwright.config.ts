import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 8098;
const loginPort = 8099;

/** The server that most tests use, with a login provider. */
export const providerUrl = `http://localhost:${port}`;
/** Another server, where people sign in with passkeys only. */
export const passkeysUrl = "http://localhost:8100";
/** Where people sign in under any name. */
export const loginUrl = `http://localhost:${loginPort}`;
export const setupCode = "setup-code-for-tests";

const worker = !!process.env["E2E_WORKER"];

/** The binary, or the version for Cloudflare Workers, with a fresh database. */
function server(url: string, settings: Record<string, string>) {
  const data = mkdtempSync(join(tmpdir(), "workout-e2e-"));
  const { host, port } = new URL(url);
  const ready = `${url}/healthz`;
  if (!worker) {
    return { url: ready, cwd: "..", command: "./next", env: { ...settings, WORKOUT_URL: url, WORKOUT_ADDR: host, WORKOUT_DB: join(data, "test.db") } };
  }
  // It finds out its address by itself, and that it needs passkeys.
  const vars = Object.entries(settings).map(([name, value]) => `--var ${name}:${value}`);
  return {
    url: ready,
    cwd: "../cloudflare/next",
    command: `../../../../node_modules/.bin/wrangler dev --port ${port} --inspector-port 0 --persist-to ${data} --show-interactive-dev-session=false ${vars.join(" ")}`,
  };
}

// Tests run against the real thing. `make e2e` and `make e2e-worker` build it
// first.
export default defineConfig({
  testDir: ".",
  // These run servers of their own, always as binaries.
  ...(worker && { testIgnore: "switch.spec.ts" }),
  fullyParallel: true,
  // Tests mostly wait, so on GitHub's small machines one per core is fine.
  ...(process.env["CI"] && { workers: "100%" }),
  forbidOnly: !!process.env["CI"],
  reporter: "list",
  outputDir: "../test-results",
  use: { ...devices["Pixel 7"], baseURL: providerUrl, trace: "retain-on-failure" },
  webServer: [
    {
      command: `go run ./cmd/devoidc -addr localhost:${loginPort}`,
      cwd: "..",
      url: `http://localhost:${loginPort}/jwks`,
    },
    server(providerUrl, {
      WORKOUT_OIDC_ISSUER: loginUrl,
      WORKOUT_OIDC_CLIENT_ID: "workout",
      WORKOUT_OIDC_CLIENT_SECRET: "dev-secret",
    }),
    server(passkeysUrl, { ...(!worker && { WORKOUT_PASSKEYS: "on" }), WORKOUT_SETUP_CODE: setupCode }),
  ],
});
