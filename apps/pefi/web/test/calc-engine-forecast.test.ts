// pefigo's pkg/finance/forecast_test.go, run each way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/calc/day.ts";
import { paths } from "../src/calc/engine/paths.ts";
import { Sfc32 } from "../src/calc/engine/random.ts";
import { StartupGrowth } from "../src/calc/engine/startup.ts";
import type { OptionInput, RoundInput, ShareChangeInput, StartupGrowthInput } from "../src/calc/engine/types.ts";
import * as u from "../src/calc/uncertain.ts";
import { type Report, type TestAccount, type TestTransfer, WAYS, near, newAccount, newTransfer, run, withBalance, withFixed, withFixedGrowth, withInterest } from "./calc-engine-helpers.ts";

type Startup = { -readonly [K in keyof StartupGrowthInput]: StartupGrowthInput[K] };

function startupGrowth(state: { total: number; owned: number; valuation: number; taxRate: number; discount: number; price: number }, later: { rounds?: RoundInput[]; shareChanges?: ShareChangeInput[]; options?: OptionInput[] } = {}): Startup {
  return {
    kind: "startup",
    totalShares: u.fixed(state.total),
    ownedShares: u.fixed(state.owned),
    valuation: u.fixed(state.valuation),
    taxRate: u.fixed(state.taxRate),
    discountFactor: u.fixed(state.discount),
    purchasePricePerShare: u.fixed(state.price),
    rounds: later.rounds ?? [],
    shareChanges: later.shareChanges ?? [],
    options: later.options ?? [],
  };
}

const round = (day: string, preMoneyValuation: number, preMoneyShares: number, investment: number): RoundInput => ({
  day: dayOf(day),
  preMoneyValuation: u.fixed(preMoneyValuation),
  preMoneyShares: u.fixed(preMoneyShares),
  investment: u.fixed(investment),
});

const change = (deltaShares: number, totalPrice = 0, cashAccountId = "", day = "2027-02-01"): ShareChangeInput => ({ day: dayOf(day), deltaShares: u.fixed(deltaShares), totalPrice: u.fixed(totalPrice), cashAccountId });

const option = (strike: number, shares: number, sourceAccountId: string, day = "2027-02-01"): OptionInput => ({ day: dayOf(day), strikePricePerShare: u.fixed(strike), numShares: u.fixed(shares), sourceAccountId });

/**
 * pefigo's startupHolding: a startup of 1,000 shares at 1,000 each, of which
 * 100 are owned, bought at 10 each, with a 30% tax on gains and a 50%
 * valuation discount. It is worth 35,300 from 2027-01-01.
 */
function startupHolding(...changes: ShareChangeInput[]): TestAccount & { growth: Startup } {
  const growth = startupGrowth({ total: 1_000, owned: 100, valuation: 1_000_000, taxRate: 0.3, discount: 0.5, price: 10 }, { shareChanges: changes });
  const account = newAccount("Startup", withBalance("2027-01-01", new StartupGrowth(growth).balance(u.goConfig(1, 1))));
  account.growth = growth;
  return account as TestAccount & { growth: Startup };
}

test("TestStartupGrowthWithoutAnInvestmentRoundIsZero", () => {
  const growth = new StartupGrowth(startupGrowth({ total: 0, owned: 100, valuation: 0, taxRate: 0.3, discount: 1, price: 0 }));
  assert.deepEqual(growth.balance(u.goConfig(1, 1)), u.fixed(0));
});

test("the startup holding of pefigo's tests is worth 35,300", () => {
  assert.deepEqual(startupHolding().snapshots[0]!.balance, u.fixed(35_300));
});

for (const way of WAYS) {
  const t = (name: string, fn: () => void) => test(`${name}, ${way.name}`, fn);
  /** pefigo's runForecast, with one sample. */
  const forecast = (start: string, end: string, interval: string, accounts: TestAccount[], ...transfers: TestTransfer[]): Report[] => run(way, 1, start, end, interval, accounts, transfers).reports;
  const days = (reports: Report[]) => reports.map((r) => r.day);
  const mean = (report: Report | undefined, account: TestAccount) => u.mean(report!.balances.get(account.id)!);

  t("TestRunForecastReportsEveryEntityOnEveryReportFromTheForecastStart", () => {
    const stale = newAccount("Stale", withBalance("2023-06-01", u.fixed(1_000)));
    const fresh = newAccount("Fresh", withBalance("2026-10-24", u.fixed(100_000)));
    const reports = forecast("2026-10-24", "2030-01-02", "*-01-01", [stale, fresh]);
    assert.deepEqual(days(reports), ["2027-01-01", "2028-01-01", "2029-01-01", "2030-01-01"]);
    for (const r of reports) assert.deepEqual([...r.balances.keys()], [stale.id, fresh.id]);
    assert.equal(mean(reports[0], stale), 1_000);
    assert.equal(mean(reports[0], fresh), 100_000);
  });

  t("TestRunForecastChargesTheForecastStartsTransfersBeforeItsFirstReport", () => {
    const account = newAccount("Checking", withBalance("2026-10-24", u.fixed(1_000)));
    const deposit = newTransfer("", account.id, 1, "*-*-24", withFixed(u.fixed(500)));
    const reports = forecast("2026-10-24", "2026-12-01", "*-*-24", [account], deposit);
    assert.deepEqual(days(reports), ["2026-10-24", "2026-11-24"]);
    assert.deepEqual(
      reports.map((r) => mean(r, account)),
      [1_500, 2_000],
    );
  });

  t("TestRunForecastStartsAnEntityWithoutASnapshotAtZero", () => {
    const checking = newAccount("Checking", withBalance("2026-10-24", u.fixed(1_000)));
    const savings = newAccount("Savings");
    const deposit = newTransfer("", savings.id, 1, "*-11-15", withFixed(u.fixed(500)));
    const reports = forecast("2026-10-24", "2026-12-02", "*-*-01", [checking, savings], deposit);
    assert.deepEqual(days(reports), ["2026-11-01", "2026-12-01"]);
    assert.deepEqual(
      reports.map((r) => mean(r, savings)),
      [0, 500],
    );
  });

  t("TestRunForecastPaysInterestIntoAnEntityWithoutASnapshot", () => {
    const payout = newAccount("Payout");
    const savings = newAccount("Savings", withBalance("2026-01-01", u.fixed(10_000)), withInterest(u.fixed(0.1), "*-12-31", payout.id));
    // The forecast starts on the payout day, so only that day's interest is paid out.
    const reports = forecast("2026-12-31", "2027-01-02", "*-01-01", [savings, payout]);
    assert.deepEqual(days(reports), ["2027-01-01"]);
    const want = 10_000 * (Math.pow(1.1, 1 / 365) - 1);
    assert.ok(near(mean(reports[0], payout), want), `${mean(reports[0], payout)}, expected ${want}`);
    assert.equal(mean(reports[0], savings), 10_000);
  });

  t("TestRunForecastIgnoresSnapshotsAfterTheForecastStart", () => {
    const recorded = newAccount("Recorded", withBalance("2026-01-01", u.fixed(1_000)), withBalance("2026-12-01", u.fixed(5_000)));
    const future = newAccount("Future", withBalance("2026-12-01", u.fixed(7_000)));
    const reports = forecast("2026-06-01", "2027-01-02", "*-01-01", [recorded, future]);
    assert.deepEqual(days(reports), ["2027-01-01"]);
    assert.equal(mean(reports[0], recorded), 1_000);
    assert.equal(mean(reports[0], future), 0);
  });

  t("TestRunForecastReportsNothingWhenTheEndIsNotAfterTheStart", () => {
    const account = newAccount("Checking", withBalance("2026-10-24", u.fixed(1_000)));
    for (const end of ["2026-10-24", "2026-10-01"]) assert.deepEqual(forecast("2026-10-24", end, "*-*-*", [account]), []);
  });

  t("TestRunForecastValuesAStartupShareAccountFromItsFirstInvestmentRoundWithSharesAndAPricePerShare", () => {
    const startup = newAccount("Startup");
    startup.growth = startupGrowth(
      { total: 0, owned: 100, valuation: 0, taxRate: 0, discount: 1, price: 0 },
      {
        rounds: [
          // Without pre-money shares.
          round("2027-02-01", 1_000_000, 0, 100_000),
          // 1,100 shares after the round, at 1,000 each.
          round("2027-03-01", 1_000_000, 1_000, 100_000),
          // Without a price per share.
          round("2027-04-01", 0, 1_000, 0),
        ],
      },
    );
    const reports = forecast("2027-01-01", "2027-05-02", "*-*-01", [startup]);
    const want: Record<string, number> = { "2027-01-01": 0, "2027-02-01": 0, "2027-03-01": 100_000, "2027-04-01": 100_000, "2027-05-01": 100_000 };
    assert.deepEqual(days(reports), Object.keys(want));
    for (const r of reports) assert.ok(near(mean(r, startup), want[r.day]!), `${mean(r, startup)} on ${r.day}`);
  });

  t("TestRunForecastAppliesEveryShareChangeOnADay", () => {
    const startup = newAccount("Startup");
    startup.growth = startupGrowth({ total: 1_000, owned: 0, valuation: 1_000_000, taxRate: 0.5, discount: 1, price: 0 }, { shareChanges: [change(10, 100), change(20, 400)] });
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [startup]);
    // 30 of 1,000 shares at 1M are worth 30,000, and half the gain over the 500 paid for them is tax.
    assert.equal(reports.length, 1);
    assert.ok(near(mean(reports[0], startup), 30_000 - (30_000 - 500) * 0.5));
  });

  t("TestRunForecastExercisesEveryOptionEndingOnADay", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(100_000)));
    const startup = newAccount("Startup");
    startup.growth = startupGrowth({ total: 1_000, owned: 0, valuation: 1_000_000, taxRate: 0, discount: 1, price: 0 }, { options: [option(10, 10, checking.id), option(10, 20, checking.id)] });
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    assert.equal(reports.length, 1);
    // Both options are exercised: 30 more shares for 300.
    assert.ok(near(mean(reports[0], startup), (30 / 1_030) * 1_000_300));
    assert.equal(mean(reports[0], checking), 99_700);
  });

  t("TestRunForecastPaysForASharePurchaseFromItsCashAccount", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    const startup = startupHolding(change(20, 400, checking.id));
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    assert.equal(reports.length, 1);
    assert.equal(mean(reports[0], checking), 600);
    // 120 shares are worth 60,000 after the discount, and cost 1,000 + 400: 30% of the gain is tax.
    assert.ok(near(mean(reports[0], startup), 60_000 - (60_000 - 1_400) * 0.3));
  });

  t("TestRunForecastPaysASharesSaleAtTheDaysPricePerShareIntoItsCashAccountLessTheTaxOnTheGain", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    // The total price entered for a sale plays no part: the shares are sold at 1,000 each.
    const startup = startupHolding(change(-40, 20_000, checking.id));
    const reports = forecast("2027-01-01", "2027-02-02", "*-*-01", [checking, startup]);
    assert.equal(reports.length, 2);
    const [before, after] = reports;
    // 40 shares at 1,000 bring in 40,000. They cost 400, so the gain is 39,600 and its tax 11,880.
    assert.ok(near(mean(after, checking), 29_120));
    // The 60 shares left are worth 30,000 after the discount, and still cost 10 each.
    assert.ok(near(mean(after, startup), 30_000 - (30_000 - 600) * 0.3));
    assert.ok(near(mean(before, checking) + mean(before, startup), 36_300));
    assert.ok(near(mean(after, checking) + mean(after, startup), 50_300));
  });

  t("TestRunForecastPaysASharesSaleAtALossIntoItsCashAccountInFull", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    const startup = startupHolding(change(-40, 20_000, checking.id));
    // A round on the day of the sale values the 1,000 shares at 5 each: it applies before the sale.
    startup.growth.rounds = [round("2027-02-01", 5_000, 1_000, 0)];
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    // 40 shares at 5 bring in 200. They cost 400: the loss of 200 is neither taxed nor deducted.
    assert.equal(reports.length, 1);
    assert.equal(mean(reports[0], checking), 1_200);
  });

  t("TestRunForecastPaysNothingForSharesSoldWithoutAPricePerShare", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    const startup = startupHolding(change(-40, 20_000, checking.id));
    // No investment round values the shares.
    startup.growth.totalShares = u.fixed(0);
    startup.growth.valuation = u.fixed(0);
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    assert.equal(reports.length, 1);
    assert.equal(mean(reports[0], checking), 1_000);
    assert.equal(mean(reports[0], startup), 0);
  });

  t("TestRunForecastCountsNoCostForSharesSoldThatWereNeverOwned", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    // Nothing checks that the shares sold are owned: 130 are sold of the 100 owned.
    const startup = startupHolding(change(-130, 0, checking.id));
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    // 130 shares at 1,000 bring in 130,000. Only the 100 owned cost anything: 91,300 is paid in.
    assert.equal(reports.length, 1);
    assert.ok(near(mean(reports[0], checking), 92_300));
  });

  t("TestRunForecastMovesNoMoneyForAShareChangeWithoutACashAccount", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(1_000)));
    const startup = startupHolding(change(20, 400), change(-60, 30_000));
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    assert.equal(reports.length, 1);
    assert.equal(mean(reports[0], checking), 1_000);
    // 120 shares cost 1,400, and the 60 left after the sale half of it.
    assert.ok(near(mean(reports[0], startup), 30_000 - (30_000 - 700) * 0.3));
  });

  t("TestRunForecastCountsAnExercisedOptionsStrikePriceAsWhatItsSharesCost", () => {
    const checking = newAccount("Checking", withBalance("2027-01-01", u.fixed(100_000)));
    const startup = newAccount("Startup");
    startup.growth = startupGrowth({ total: 1_000, owned: 0, valuation: 1_000_000, taxRate: 0.5, discount: 1, price: 0 }, { options: [option(100, 10, checking.id)] });
    const reports = forecast("2027-01-01", "2027-02-02", "*-02-01", [checking, startup]);
    assert.equal(reports.length, 1);
    // 10 of 1,010 shares of 1,001,000, bought for the strike price of 1,000: half the gain over it is tax.
    const gross = (10 / 1_010) * 1_001_000;
    assert.ok(near(mean(reports[0], startup), gross - (gross - 1_000) * 0.5));
  });

  // A share change or an exercised option moves its money once the day's growth is worked out on every
  // account. pefigo runs these 50 times, since its accounts grow in no particular order. Here the order
  // is the input's, so both orders are run.
  const dailyGrowth = Math.pow(1.1, 1 / 365);
  const moves: Record<string, { checking: number; startup: (checkingId: string) => TestAccount; want: number }> = {
    // 40 shares at 1,000 less the 11,880 of tax are paid in on the 1st, and grow on the 2nd.
    "a sale": { checking: 0, startup: (id) => startupHolding(change(-40, 0, id)), want: 28_120 * dailyGrowth },
    // The 1,000 grow on the 1st, the 400 are paid, and the rest grows on the 2nd.
    "a purchase": { checking: 1_000, startup: (id) => startupHolding(change(20, 400, id)), want: (1_000 * dailyGrowth - 400) * dailyGrowth },
    // The 100,000 grow on the 1st, the strike price of 300 is paid, and the rest grows on the 2nd.
    "an exercised option": {
      checking: 100_000,
      startup: (id) => {
        const startup = startupHolding();
        startup.growth.options = [option(10, 30, id)];
        return startup;
      },
      want: (100_000 * dailyGrowth - 300) * dailyGrowth,
    },
  };
  for (const [name, tc] of Object.entries(moves)) {
    t(`TestRunForecastMovesTheMoneyOfShareChangesAndOptionsAfterTheDaysGrowth/${name}`, () => {
      for (const startupFirst of [false, true]) {
        const checking = newAccount("Checking", withBalance("2027-02-01", u.fixed(tc.checking)), withFixedGrowth(u.fixed(0.1)));
        const startup = tc.startup(checking.id);
        const reports = forecast("2027-02-01", "2027-02-03", "*-02-02", startupFirst ? [startup, checking] : [checking, startup]);
        assert.equal(reports.length, 1);
        assert.ok(near(mean(reports[0], checking), tc.want), `${mean(reports[0], checking)}, expected ${tc.want}`);
      }
    });
  }

  // Floating-point sums depend on their order: 1e16 less 1 then 2 is not 1e16 less 2 then 1. Two startups
  // paying from one account on one day give one balance however the accounts are ordered.
  t("TestRunForecastMovesSeveralStartupsMoneyOnADayInOneOrder", () => {
    const seen = new Set<number>();
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [2, 1, 0]]) {
      const checking = newAccount("Checking", withBalance("2027-02-01", u.fixed(1e16)));
      // pefigo's IDs are random. Here the two startups keep theirs, since the order of the moves follows them.
      const startups = [1, 2].map((price) => ({ ...startupHolding(change(20, price, checking.id)), id: `startup paying ${price}` }));
      const accounts = [checking, ...startups];
      const reports = forecast("2027-02-01", "2027-02-02", "*-02-01", order.map((i) => accounts[i]!));
      assert.equal(reports.length, 1);
      seen.add(mean(reports[0], checking));
    }
    assert.equal(seen.size, 1);
  });
}

test("a future keeps one number for an uncertain transfer, where pefigo draws it again for each side", () => {
  const from = newAccount("From", withBalance("2027-01-01", u.fixed(1_000)));
  const to = newAccount("To");
  const transfer = newTransfer(from.id, to.id, 1, "*-*-01", withFixed(u.uniform(100, 200)));
  const total = (way: (typeof WAYS)[number]) => {
    const balances = run(way, 500, "2027-01-01", "2027-01-02", "*-*-*", [from, to], [transfer]).reports[0]!.balances;
    const a = balances.get(from.id)!;
    const b = balances.get(to.id)!;
    assert.ok(a.kind === "empirical" && b.kind === "empirical");
    return Array.from(a.samples, (x, i) => x + b.samples[i]!);
  };
  // Followed as futures, no money is made or lost in any of them.
  assert.ok(total(WAYS[0]!).every((sum) => Math.abs(sum - 1_000) < 1e-9));
  assert.ok(total(WAYS[1]!).some((sum) => Math.abs(sum - 1_000) > 1));
  // The same seed gives the same futures.
  assert.deepEqual(paths(new Sfc32(7), 3).sample(u.uniform(0, 1)), paths(new Sfc32(7), 3).sample(u.uniform(0, 1)));
});
