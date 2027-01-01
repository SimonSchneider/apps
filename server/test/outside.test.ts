import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import { fetchPublic } from "../outside-light.ts";
import { fetchFromWorker, isPublic } from "../outside.ts";

test("only addresses on the internet are public", () => {
  for (const [address, want] of Object.entries({
    "93.184.216.34": true,
    "8.8.8.8": true,
    "172.15.255.255": true,
    "2a00:1450:4001::1": true,
    "127.0.0.1": false,
    "127.1.2.3": false,
    "0.0.0.0": false,
    "10.0.0.1": false,
    "172.16.0.1": false,
    "172.31.255.255": false,
    "192.168.1.1": false,
    "169.254.169.254": false, // cloud metadata
    "100.100.100.100": false,
    "224.0.0.1": false,
    "255.255.255.255": false,
    "::": false,
    "::1": false,
    "::ffff:192.168.1.1": false,
    "::ffff:8.8.8.8": true,
    "::192.168.1.1": false,
    "64:ff9b::c0a8:101": false,
    "2002:c0a8:101::": false,
    "2001:0:c0a8:101::": false,
    "fe80::1%eth0": false,
    "fd00::1": false,
    "ff02::1": false,
    "example.com": false,
    "": false,
  })) assert.equal(isPublic(address), want, address);
});

test("nothing else is reached", async () => {
  let reached = 0;
  const server = createServer((_, res) => (reached++, res.end("secret")));
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  after(() => server.close());
  const port = (server.address() as AddressInfo).port;
  for (const host of ["127.0.0.1", "localhost", "2130706433", "[::ffff:127.0.0.1]"]) {
    for (const address of [`http://${host}:${port}/`, `http://${host}/`]) {
      for (const get of [fetchPublic, fetchFromWorker]) await assert.rejects(get(new URL(address), {}, AbortSignal.timeout(1000)), /public/, address);
    }
  }
  assert.equal(reached, 0);
});
