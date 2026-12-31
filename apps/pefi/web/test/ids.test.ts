import assert from "node:assert/strict";
import { test } from "node:test";
import { balanceId, importedId, oldIdOf, prefixOf, rateId, VALID_ID } from "../src/model/ids.ts";
import { creationStamp, importStamp } from "../src/model/stamps.ts";

/** What the server takes as a stamp, see internal/platform/store/merge.go. */
const STAMP = /^[0-9a-f]{16}-[0-9a-z]{8}$/;

test("the prefix is the economy's id as 16 bytes in base64url", () => {
  // 16 bytes of zeros are 22 times A, and 16 of ones end in the two bits that are left.
  assert.equal(prefixOf("00000000-0000-0000-0000-000000000000"), "AAAAAAAAAAAAAAAAAAAAAA");
  assert.equal(prefixOf("ffffffff-ffff-ffff-ffff-ffffffffffff"), "_____________________w");
  // 0xfb 0xef 0xbe are the six bits 111110 four times, which is "-" four times.
  assert.equal(prefixOf("fbefbefb-efbe-fbef-befb-efbefbefbefb"), "----------------------".slice(0, 21) + "w");
  assert.equal(prefixOf(crypto.randomUUID()).length, 22);
});

test("an economy whose id is no UUID still gets a prefix that fits and stays", () => {
  const odd = ["economy1", "local-economy", "ABCDEF01-0000-0000-0000-000000000000", "x".repeat(64), "å"];
  const prefixes = odd.map(prefixOf);
  for (const prefix of prefixes) assert.match(prefix, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(new Set(prefixes).size, odd.length);
  assert.deepEqual(odd.map(prefixOf), prefixes);
  // Written down, so that a change to the hash is noticed: ids are for good.
  assert.equal(prefixOf("economy1"), "LoKCyuie_eGGNo2QFIrfIQ");
  // Upper case is another id, so it must not get the prefix of the UUID in lower case.
  assert.notEqual(prefixOf("ABCDEF01-0000-0000-0000-000000000000"), prefixOf("abcdef01-0000-0000-0000-000000000000"));
});

test("what came from pefigo keeps its id as the end of the new one", () => {
  const economy = "00000000-0000-0000-0000-000000000000";
  assert.equal(importedId(economy, "UyXLiIeUZgBkZDK"), "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK");
  assert.equal(oldIdOf(economy, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK"), "UyXLiIeUZgBkZDK");
  // pefigo's ids can start with a dash, and a migration made some with one inside.
  assert.equal(oldIdOf(economy, importedId(economy, "-mig-a_b")!), "-mig-a_b");
  // The longest are 32 characters, which gives 55.
  const long = importedId(economy, "r7TIHPKetrWNT0TDHJ9bsqnd2nkSN6jH")!;
  assert.equal(long.length, 55);
  for (const old of ["a", "abcd", "UyXLiIeUZgBkZDK", "r7TIHPKetrWNT0TDHJ9bsqnd2nkSN6jH"]) assert.match(importedId(economy, old)!, VALID_ID);
  for (const old of ["", "a b", "å", "a".repeat(33), "a/b"]) assert.equal(importedId(economy, old), undefined);
  // Made here, or in another economy.
  assert.equal(oldIdOf(economy, crypto.randomUUID()), undefined);
  assert.equal(oldIdOf("ffffffff-ffff-ffff-ffff-ffffffffffff", long), undefined);
});

test("the order of pefigo's ids is the order of the new ones", () => {
  const economy = crypto.randomUUID();
  const old = ["-a", "0", "A", "Zz", "_", "a", "mig-x", "z"]; // in the order of their bytes, as SQLite compares them
  assert.deepEqual(old.map((id) => importedId(economy, id)!).sort(), old.map((id) => importedId(economy, id)!));
});

test("a balance's id follows from its account and its day", () => {
  // 2026-01-01 is day 20454, which is 15 * 36² + 28 * 36 + 6: f, s and 6.
  assert.equal(balanceId("AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK", "2026-01-01"), "b0fs6-AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK");
  assert.equal(balanceId("account-1", 20454), "b0fs6-account-1");
  assert.equal(balanceId("account-1", "1970-01-01"), "b0000-account-1");
  assert.equal(balanceId("account-1", "1970-02-06"), "b0010-account-1"); // day 36
  assert.equal(balanceId("account-1", "1969-12-31"), "b-0001-account-1");
  // An imported account has 55 characters, and its balance then 61.
  const account = importedId(crypto.randomUUID(), "r7TIHPKetrWNT0TDHJ9bsqnd2nkSN6jH")!;
  assert.equal(balanceId(account, "2026-12-31").length, 61);
  assert.match(balanceId(account, "9999-12-31"), VALID_ID);
  assert.match(balanceId(crypto.randomUUID(), "2026-12-31"), VALID_ID);
  // One day after another, in the order of the ids.
  const days = ["1999-12-31", "2000-01-01", "2026-01-31", "2026-02-01", "2040-06-15"];
  assert.deepEqual(days.map((d) => balanceId("account-1", d)).sort(), days.map((d) => balanceId("account-1", d)));
  assert.throws(() => balanceId("x".repeat(60), "2026-01-01"));
  assert.throws(() => balanceId("account-1", 1.5));
});

test("a rate's id follows from the economy and the currency", () => {
  assert.equal(rateId("00000000-0000-0000-0000-000000000000", "EUR"), "AAAAAAAAAAAAAAAAAAAAAA_EUR");
  assert.match(rateId(crypto.randomUUID(), "USD"), VALID_ID);
  assert.throws(() => rateId(crypto.randomUUID(), "euro"));
  // Never the id of something imported, which has a dash there.
  assert.notEqual(rateId("00000000-0000-0000-0000-000000000000", "EUR")[22], "-");
});

test("the stamp of an import has the export's time, and the rest follows from what it is about", () => {
  // 2026-12-31 12:00:00 UTC is 1798718400000 ms, which is 1a2cbf8a600 in hex.
  const at = Date.UTC(2026, 11, 31, 12);
  assert.equal(at, 1798718400000);
  const stamp = importStamp(at, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK");
  assert.match(stamp, STAMP);
  assert.equal(stamp.slice(0, 12), "01a2cbf8a600");
  assert.equal(importStamp(at, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK"), stamp);
  // Written down, so that a change is noticed: other devices make the same one.
  assert.equal(stamp, "01a2cbf8a600dbde-fjedupo2");
  assert.notEqual(importStamp(at, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDL"), stamp);
  assert.notEqual(importStamp(at, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK", 1), stamp);
  assert.equal(importStamp(at + 1000, "AAAAAAAAAAAAAAAAAAAAAA-UyXLiIeUZgBkZDK").slice(12), stamp.slice(12));
  // A later export has the later stamp, whatever it is about.
  assert.ok(importStamp(at + 1, "a") > importStamp(at, "zzzz"));
  assert.throws(() => importStamp(-1, "a"));
  assert.throws(() => importStamp(2 ** 48, "a"));
  assert.throws(() => importStamp(1.5, "a"));
});

test("ten thousand entities of one export get ten thousand stamps", () => {
  const prefix = prefixOf(crypto.randomUUID());
  const stamps = new Set<string>();
  for (let i = 0; i < 10_000; i++) stamps.add(importStamp(1798718400000, `${prefix}-${i.toString(36).padStart(15, "0")}`));
  assert.equal(stamps.size, 10_000);
});

test("the stamp that makes an economy is before every time", () => {
  const stamp = creationStamp("00000000-0000-0000-0000-000000000000");
  assert.match(stamp, STAMP);
  assert.ok(stamp < importStamp(1, "anything"));
  assert.equal(stamp.slice(0, 17), "0000000000000000-");
  assert.notEqual(creationStamp(crypto.randomUUID()), stamp);
});
