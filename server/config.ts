// Reads the settings that all apps have. Those of "my-app" start with MY_APP_.
import type { AuthConfig } from "./auth.ts";
import { siteOf } from "./passkey.ts";
import type { Store } from "./store.ts";
import { createLink, findUsers, RECOVERY_LINK_TTL } from "./users.ts";

export type Settings = Record<string, string | undefined>;

/** What all apps need to know, and whatever else an app has settings for. */
export interface Config extends AuthConfig {
  /** An app's own setting, or "" if there's none. Without the start of its name. */
  setting(name: string): string;
}

/** Nothing else keeps strangers from trying codes. */
const MIN_SETUP_CODE = 16;

/** An app for iPhone as Apple calls it: the 10 characters of its team, and its own id. */
const APPLE_APP = /^[A-Z0-9]{10}(\.[A-Za-z0-9-]+)+$/;

/** The start of an app's settings, which is also its name in wrangler.jsonc. */
export const prefixOf = (id: string): string => id.toUpperCase().replaceAll("-", "_");

/** Reads the settings, and says everything that's wrong with them. Where there are files, any may be in one. */
export function readConfig({ id, sessionTtl = "2160h" }: { id: string; sessionTtl?: string }, settings: Settings, readFile?: (name: string) => string): Config {
  const wrong: string[] = [];
  const name = (setting: string) => `${prefixOf(id)}_${setting}`;
  const get = (setting: string, fallback = "") => settings[name(setting)] || fallback;
  const required = (setting: string) => {
    if (!get(setting)) wrong.push(`${name(setting)} is not set`);
    return get(setting);
  };
  const secret = (setting: string) => {
    const file = readFile && get(`${setting}_FILE`);
    if (!file) return get(setting);
    try {
      return readFile(file).trim();
    } catch (err) {
      wrong.push(String(err));
      return "";
    }
  };

  const address = required("URL");
  const publicUrl = URL.parse(address) ?? new URL("http://localhost");
  if (address && (!/^https?:\/\//.test(address) || !URL.canParse(address) || publicUrl.pathname !== "/")) {
    wrong.push(`${name("URL")} must look like https://${id}.example.com, got "${address}"`);
  }
  // They're on wherever they can work.
  const passkeys = get("PASSKEYS");
  const hasProvider = !!(get("OIDC_ISSUER") || get("OIDC_CLIENT_ID"));
  if (passkeys && passkeys !== "on" && passkeys !== "off") wrong.push(`${name("PASSKEYS")} must be on or off, got "${passkeys}"`);
  const config: Config = { publicUrl, sessionTtl: readDuration(get("SESSION_TTL", sessionTtl)), setupCode: secret("SETUP_CODE"), setting: secret };
  if (passkeys !== "off" && address) {
    try {
      config.site = siteOf(publicUrl);
    } catch (err) {
      if (passkeys || !hasProvider) wrong.push(`${name("URL")}: ${(err as Error).message}`);
    }
  }
  const apps = get("APPLE_APPS").split(/[\s,]+/).filter(Boolean);
  for (const app of apps) if (!APPLE_APP.test(app)) wrong.push(`${name("APPLE_APPS")} must have apps such as ABCDE12345.com.example.${id}, got "${app}"`);
  // Without passkeys there's nothing for them to use. That's no mistake: the setting can come with the app, for wherever it runs.
  if (apps.length > 0 && config.site) config.appleApps = apps;
  if (passkeys === "off" || hasProvider) {
    config.provider = { issuer: required("OIDC_ISSUER"), id: required("OIDC_CLIENT_ID"), secret: secret("OIDC_CLIENT_SECRET") };
  }
  if (config.setupCode && config.setupCode.length < MIN_SETUP_CODE) wrong.push(`${name("SETUP_CODE")} must have at least ${MIN_SETUP_CODE} characters`);
  if (!(config.sessionTtl > 0)) wrong.push(`${name("SESSION_TTL")} must be a duration such as 720h`);
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
  return config;
}

/** Reads "1h30m" as milliseconds, or as NaN if it isn't a duration. */
function readDuration(text: string): number {
  const units: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
  if (!/^(\d+(\.\d+)?(h|ms|m|s))+$/.test(text)) return Number.NaN;
  return [...text.matchAll(/([\d.]+)(h|ms|m|s)/g)].reduce((sum, [, n, unit]) => sum + Number(n) * units[unit!]!, 0);
}

/**
 * Makes a link that lets someone who lost their passkeys add a new one, given
 * their name, email address or id. Returns what to tell whoever asked.
 */
export function recover(config: AuthConfig, store: Store, who: string): string {
  if (!config.site) throw new Error("this only helps with passkeys, which aren't on");
  const [user, ...others] = findUsers(store, who);
  if (!user) throw new Error(`there's nobody called "${who}"`);
  if (others.length > 0) {
    const ids = [user, ...others].map((u) => `\n  ${u.id}  ${u.name} ${u.email}`).join("");
    throw new Error(`several people are called "${who}". Use one of these ids instead:${ids}`);
  }
  const link = new URL(`/passkey/${createLink(store, user.id, RECOVERY_LINK_TTL)}`, config.publicUrl);
  return `Send this link to ${user.name} only. It lets whoever opens it into the account, once, for 24 hours:\n\n  ${link}`;
}
