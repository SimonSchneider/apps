import assert from "node:assert/strict";
import { test } from "node:test";
import { NotFound } from "../../../../server/errors.ts";
import { DAY, HOUR, MINUTE } from "../../../../server/store.ts";
import { saveFeed } from "../offers/feeds.ts";
import { Robots } from "../offers/robots.ts";
import { CHECK_EVERY, RETRY_FAILED, RETRY_REFUSED, type Source } from "../offers/service.ts";
import { Host } from "./host.ts";

test("robots.txt is understood", () => {
  const r = new Robots(
    `
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /kassa   # checkout
Disallow: /*?sort=
Allow: /kassa/info$
Crawl-delay: 10
Visit-time: 0400-0845
Sitemap: https://example.com/sitemap.xml
`,
    "mealplanner",
  );
  for (const [path, want] of Object.entries({ "/": true, "/kassa/1": false, "/kassa/info": true, "/kassa/info/x": false, "/a?sort=b": false, "/a?q=b": true })) {
    assert.equal(r.allows(path), want, path);
  }
  assert.equal(r.delay, 10_000);
  for (const [clock, want] of Object.entries({ "03:59": false, "04:00": true, "08:44": true, "08:45": false })) {
    assert.equal(r.isOpen(Date.parse(`2027-01-01T${clock}:00Z`)), want, clock);
  }
  const own = new Robots("User-agent: *\nDisallow: /\n\nUser-agent: other\nUser-agent: MealPlanner\nDisallow: /a", "mealplanner");
  assert.ok(own.allows("/b") && !own.allows("/a"), "the group with our name should win");
});

/** A pretend website, which isn't modelled on a real one, and a source that reads it. */
function shop(robots = "") {
  const site = { status: 200, empty: false, log: [] as string[] };
  const source: Source = {
    chain: "hemkop",
    async branches(client) {
      await client.get("https://shop.example/branches");
      return [{ id: "1", name: "One", place: "Lund" }, { id: "2", name: "Two", place: "Malmö" }];
    },
    async offers(client, branch) {
      await client.get(`https://shop.example/offers/${branch}`);
      return site.empty ? [] : [{ id: "a", name: "Smör", deal: "45 kr" }];
    },
  };
  const host = new Host(
    "2027-01-01T00:00:00Z",
    async (address) => {
      const { pathname } = new URL(address);
      site.log.push(`${new Date(host.now).toISOString().slice(11, 19)} ${pathname}`);
      return pathname === "/robots.txt" ? new Response(robots) : new Response("ok", { status: site.status });
    },
    [source],
  );
  return { site, host, service: host.service };
}

test("offers are read politely, and only for stores that are used", async () => {
  const { site, host, service } = shop("User-agent: *\nCrawl-delay: 10\nVisit-time: 0400-0845");
  await host.sleep(HOUR - 1);
  assert.deepEqual(site.log, [], "read what nobody asked for");
  await host.sleep(1);
  assert.deepEqual(service.branches("hemkop"), []);
  await host.sleep(4 * HOUR - 10_000);
  await host.sleep(10_000);
  assert.throws(() => service.offers("hemkop", "../kassa"), NotFound);
  assert.throws(() => service.offers("nope", "1"), NotFound);
  assert.equal(service.offers("hemkop", "2").fetchedAt, null);
  await host.sleep(MINUTE);
  const got = service.offers("hemkop", "2");
  assert.ok(got.fetchedAt && got.offers.length === 1 && !got.failing);
  assert.deepEqual(site.log, ["01:00:00 /robots.txt", "04:00:10 /branches", "05:00:00 /offers/2"]);
});

test("old offers stay when the website changes or refuses", async () => {
  const { site, host, service } = shop();
  service.branches("hemkop");
  await host.sleep(MINUTE);
  saveFeed(host.server.store, "hemkop", "1", [{ id: "a", name: "Smör", deal: "45 kr" }], host.now - DAY);
  await host.choose(["hemkop", "1"]);
  site.empty = true;
  await host.sleep(CHECK_EVERY);
  const got = service.offers("hemkop", "1");
  assert.ok(got.offers.length === 1 && got.failing);
  site.status = 403;
  site.log = [];
  await host.sleep(RETRY_FAILED + RETRY_REFUSED + HOUR);
  assert.ok(site.log.length > 0 && site.log.length <= 4, `asked too often after being refused: ${site.log}`);
});

test("each step reads one thing that was asked for", async () => {
  const { site, host, service } = shop();
  assert.equal(await service.step(), CHECK_EVERY);
  assert.deepEqual([site.log, host.asked], [[], 0]);
  service.branches("hemkop");
  assert.equal(host.asked, 1);
  assert.equal(await service.step(), 0);
  assert.equal(await service.step(), CHECK_EVERY);
  service.offers("hemkop", "1");
  service.offers("hemkop", "2");
  assert.equal(await service.step(), 0);
  assert.equal(await service.step(), 0);
  assert.equal(await service.step(), CHECK_EVERY);
  assert.equal(service.offers("hemkop", "2").offers.length, 1);
  assert.equal(host.asked, 3);
});
