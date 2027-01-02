import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chooseApps, findApps, makeConfig, readJsonc } from "../config.mjs";

const app = (name, vars = {}, folders = []) => ({ name, main: `/apps/${name}/worker.js`, date: "2026-12-01", flags: [], vars, bindings: [{ name: "DATA", class: "Data" }], classes: ["Data"], folders });
const apps = [app("my", { MY_THEME: "dark", MY_LANG: "sv" }), app("my-app")];

test("every app's wrangler.jsonc is understood", () => {
  const found = findApps(join(import.meta.dirname, "../../apps"));
  assert.ok(found.length >= 5);
  for (const { name, main, date, bindings, classes, folders } of found) {
    assert.ok(name && main.endsWith("dist/worker.js") && date, name);
    assert.deepEqual(folders, name === "homestead" ? ["HOMESTEAD_FILES"] : [], name);
    assert.deepEqual([bindings.length, classes.length], [1, 1], name);
    assert.equal(bindings[0].class, classes[0], name);
  }
});

test("JSON may have comments and commas at the end", () => {
  assert.deepEqual(readJsonc('{ // why\n "a": "http://x, }", /* no */ "b": ["\\"//", 1, ], }'), { a: "http://x, }", b: ['"//', 1] });
});

test("the apps that run are those with an address, each with its own settings", () => {
  const [only, ...none] = chooseApps(apps, { MY_APP_URL: "https://app.example.com", OTHER: "x" });
  assert.deepEqual([only.name, only.host, only.settings, none], ["my-app", "app.example.com", { MY_APP_URL: "https://app.example.com" }, []]);
  const [my, other] = chooseApps(apps, { MY_URL: "https://my.example.com", MY_THEME: "light", MY_APP_URL: "https://app.example.com", MY_APP_KEY_FILE: "/run/key" }, () => "secret\n");
  assert.deepEqual(my.settings, { MY_URL: "https://my.example.com", MY_THEME: "light", MY_LANG: "sv" });
  assert.equal(other.settings.MY_APP_KEY, "secret");
});

test("what's wrong with the settings is said", () => {
  for (const [env, message] of [
    [{}, /at least one app an address, in MY_URL, MY_APP_URL/],
    [{ MY_PASSKEYS: "on" }, /MY_URL must be/],
    [{ MY_URL: "my.example.com" }, /MY_URL must be/],
    [{ MY_URL: "https://a.example.com", MY_APP_URL: "https://a.example.com/" }, /MY_APP_URL is another app's address too/],
    [{ MY_URL: "https://a.example.com", MY_KEY_FILE: "/does/not/exist" }, /MY_KEY_FILE: ENOENT/],
  ]) {
    assert.throws(() => chooseApps(apps, env), message);
  }
});

test("a setting can't break out of the config", () => {
  const config = makeConfig(chooseApps([app("my")], { MY_URL: "https://my.example.com", MY_KEY: 'a"\\\n\u00e5)' }), { router: "/r.js", data: "/data", address: "0.0.0.0:8080" });
  assert.ok(config.includes('(name = "MY_KEY", text = "a\\"\\\\\\x0aå)")'), config);
});

test("an app that takes files has a folder for them, and no other app can reach it", () => {
  const config = makeConfig(chooseApps([app("my", {}, ["MY_FILES"]), app("other")], { MY_URL: "https://my.example.com", OTHER_URL: "https://other.example.com" }), { router: "/r.js", data: "/data", address: "0.0.0.0:8080" });
  assert.ok(config.includes('(name = "MY_FILES", service = "my files")'), config);
  assert.ok(config.includes('(name = "my files", disk = (path = "/data/my/files", writable = true))'), config);
  assert.equal(config.split('"my files"').length, 3, config);
  assert.ok(!config.includes("other files"), config);
});
