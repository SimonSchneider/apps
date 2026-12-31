import assert from "node:assert/strict";
import { dayOf } from "../src/calc/day.ts";
import { postMoney, shareState } from "../src/calc/shares.ts";
import { keys, num, numbers, same, vectors } from "./calc-vectors.ts";

const file = vectors("startup_share_state");

file.section("derive_share_state", (vector) => {
  // changes is null for an account without share changes.
  const v = keys<{ changes: unknown[] | null; as_of: string; shares_owned: unknown; avg_purchase_price_per_share: unknown }>(vector, ["changes", "as_of", "shares_owned", "avg_purchase_price_per_share"]);
  const changes = (v.changes ?? []).map((change) => {
    assert.ok(Array.isArray(change) && change.length === 3 && typeof change[0] === "string", "a change is [date, delta shares, total price]");
    return { date: dayOf(change[0]), deltaShares: num(change[1]), totalPrice: num(change[2]) };
  });
  const state = shareState(changes, dayOf(v.as_of));
  same(state.ownedShares, v.shares_owned, "shares_owned");
  same(state.purchasePricePerShare, v.avg_purchase_price_per_share, "avg_purchase_price_per_share");
});

file.section("post_money", (vector) => {
  const [valuation, preMoneyShares, investment, postValuation, postShares] = numbers(vector, 5) as [number, number, number, number, number];
  const after = postMoney({ valuation, preMoneyShares, investment });
  same(after.valuation, postValuation, "valuation");
  same(after.shares, postShares, "shares");
});

file.done();
