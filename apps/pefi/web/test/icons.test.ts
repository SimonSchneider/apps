import assert from "node:assert/strict";
import { test } from "node:test";
import { SiteIcons } from "../src/icons/icons.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ICON = "data:image/png;base64,AAAA";

/** A device with what it keeps, and a server that answers with `answers`, or not at all. */
function device(answers: Record<string, string | null>) {
  const kept = new Map<string, unknown>();
  const saved = { saved: async <T>(name: string) => structuredClone(kept.get(name)) as T | undefined, save: async (name: string, value: unknown) => void kept.set(name, structuredClone(value)) };
  const it = { now: 1e12, online: true, asked: [] as string[], most: 0, answers, open };
  let asking = 0;
  function open(signedIn = true): SiteIcons {
    const icons = new SiteIcons(async (host) => {
      it.asked.push(host);
      it.most = Math.max(it.most, ++asking);
      await new Promise((done) => setTimeout(done));
      asking--;
      if (!it.online) throw new Error("offline");
      return it.answers[host] ?? null;
    }, () => it.now);
    icons.keepIn(saved, signedIn);
    return icons;
  }
  return it;
}

test("an icon is asked for once, kept on the device, and asked for again after a month", async () => {
  const on = device({ "a.example": ICON });
  const icons = on.open();
  let told = 0;
  icons.subscribe(() => told++);
  await Promise.all([icons.want("a.example"), icons.want("a.example"), icons.want("")]);
  assert.deepEqual([icons.get("a.example"), told, on.asked], [ICON, 1, ["a.example"]]);

  on.online = false;
  const later = on.open();
  assert.equal(later.get("a.example"), undefined);
  await later.want("a.example");
  assert.deepEqual([later.get("a.example"), on.asked.length], [ICON, 1]);

  // The website doesn't give it anymore: the one that is here stays.
  on.now += 31 * DAY;
  on.online = true;
  on.answers = {};
  await later.want("a.example");
  assert.deepEqual([later.get("a.example"), on.asked.length], [ICON, 2]);
});

test("a website without one is asked again after a day, and after a failure nothing is for a minute", async () => {
  const on = device({});
  const icons = on.open();
  await icons.want("a.example");
  on.now += 23 * HOUR;
  await icons.want("a.example");
  assert.equal(on.asked.length, 1);
  on.now += 2 * HOUR;
  on.online = false;
  await icons.want("a.example");
  await icons.want("b.example");
  assert.deepEqual(on.asked, ["a.example", "a.example"]);
  on.now += 61_000;
  on.online = true;
  on.answers = { "b.example": ICON };
  await icons.want("b.example");
  assert.equal(icons.get("b.example"), ICON);
});

test("without an account nothing is asked, and a few at a time with one", async () => {
  const hosts = Array.from({ length: 10 }, (_, i) => `${i}.example`);
  const on = device(Object.fromEntries(hosts.map((host) => [host, ICON])));
  await on.open(false).want("0.example");
  assert.deepEqual(on.asked, []);
  const icons = on.open();
  await Promise.all(hosts.map((host) => icons.want(host)));
  assert.deepEqual([on.asked.length, on.most, hosts.every((host) => icons.get(host) === ICON)], [10, 3, true]);
});
