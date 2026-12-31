// The kit's sampler writes made-up rows, so it is only where the app is developed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { onOwnComputer } from "../src/screens/settings/local.ts";

test("the sampler is on localhost and 127.0.0.1, and nowhere else", () => {
  assert.equal(onOwnComputer("localhost"), true);
  assert.equal(onOwnComputer("127.0.0.1"), true);
  for (const elsewhere of ["pefi.example", "localhost.example", "app.localhost", "127.0.0.1.example", "192.168.1.20", "0.0.0.0", "[::1]", ""]) assert.equal(onOwnComputer(elsewhere), false, elsewhere);
});
