import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig, type Settings } from "../config.ts";

const files: Record<string, string> = { "/run/secret": "from a file\n", "/run/code": "0123456789abcdef\n" };
const read = (settings: Settings) =>
  readConfig({ id: "my-app" }, settings, (name) => files[name] ?? assert.fail(`there's no ${name}`));

const provider = { MY_APP_URL: "https://my.example.com", MY_APP_OIDC_ISSUER: "https://login.example.com", MY_APP_OIDC_CLIENT_ID: "my-app" };
const passkeys = { MY_APP_URL: "https://my.example.com", MY_APP_PASSKEYS: "on" };

test("a secret can be in a file", () => {
  assert.equal(read({ ...provider, MY_APP_OIDC_CLIENT_SECRET_FILE: "/run/secret" }).provider?.secret, "from a file");
  assert.equal(read({ ...passkeys, MY_APP_SETUP_CODE_FILE: "/run/code" }).setupCode, "0123456789abcdef");
  assert.equal(read({ ...passkeys, MY_APP_KEY_FILE: "/run/secret" }).setting("KEY"), "from a file", "and so can an app's own");
});

test("either way to sign in is enough, and both may be on", () => {
  assert.equal(read({ ...provider, MY_APP_PASSKEYS: "off" }).site, undefined);
  assert.equal(read(passkeys).provider, undefined);
  const both = read({ ...provider, ...passkeys });
  assert.ok(both.site && both.provider);
});

test("passkeys are on where they can work, unless they're turned off", () => {
  assert.ok(read({ MY_APP_URL: "https://my.example.com" }).site);
  assert.ok(read(provider).site);
  // A server at home that always had a login provider goes on as it was.
  assert.equal(read({ ...provider, MY_APP_URL: "http://192.168.1.2:8080" }).site, undefined);
  assert.throws(() => read({ MY_APP_URL: "http://192.168.1.2:8080" }), /MY_APP_URL: passkeys need a host name/);
  assert.throws(() => read({ ...provider, MY_APP_URL: "http://my.home", MY_APP_PASSKEYS: "on" }), /MY_APP_URL: passkeys need https/);
  assert.throws(() => read({ MY_APP_URL: "https://my.example.com", MY_APP_PASSKEYS: "off" }), /OIDC_ISSUER is not set/);
});

test("apps for iPhone that may use the passkeys are named as Apple names them", () => {
  assert.equal(read(passkeys).appleApps, undefined);
  assert.deepEqual(read({ ...passkeys, MY_APP_APPLE_APPS: "ABCDE12345.com.example.my-app, ABCDE12345.com.example.other" }).appleApps, ["ABCDE12345.com.example.my-app", "ABCDE12345.com.example.other"]);
  assert.throws(() => read({ ...passkeys, MY_APP_APPLE_APPS: "com.example.my-app" }), /MY_APP_APPLE_APPS must have apps such as ABCDE12345.com.example.my-app, got "com.example.my-app"/);
  assert.equal(read({ ...provider, MY_APP_PASSKEYS: "off", MY_APP_APPLE_APPS: "ABCDE12345.com.example.my-app" }).appleApps, undefined, "without passkeys there's nothing to use");
});

test("everything that's wrong is said at once", () => {
  assert.throws(() => read({}), { message: "MY_APP_URL is not set" });
  for (const [settings, message] of [
    [{ ...provider, MY_APP_URL: "my.example.com" }, /MY_APP_URL must look like/],
    [{ ...provider, MY_APP_URL: "https://example.com/my" }, /MY_APP_URL must look like/],
    [{ ...passkeys, MY_APP_PASSKEYS: "yes" }, /MY_APP_PASSKEYS must be on or off/],
    [{ ...passkeys, MY_APP_OIDC_ISSUER: "https://login.example.com" }, /MY_APP_OIDC_CLIENT_ID is not set/],
    [{ ...passkeys, MY_APP_SETUP_CODE: "short" }, /MY_APP_SETUP_CODE must have at least 16/],
    [{ ...passkeys, MY_APP_SETUP_CODE_FILE: "/run/nothing" }, /there's no \/run\/nothing/],
    [{ ...provider, MY_APP_SESSION_TTL: "soon" }, /MY_APP_SESSION_TTL must be a duration/],
    [{ ...provider, MY_APP_SESSION_TTL: "0h" }, /MY_APP_SESSION_TTL must be a duration/],
  ] as [Settings, RegExp][]) {
    assert.throws(() => read(settings), message);
  }
});
