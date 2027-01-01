import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Fields } from "../../../../web/platform/sync/protocol.ts";
import { acceptInvite, createInvite } from "../../../../server/sharing.ts";
import { VIEWER } from "../../../../server/store.ts";
import { Person, start } from "../../../../server/testing.ts";
import { accounts, budget, netWorth, salaries } from "../../web/src/calc/plans/index.ts";
import { file, type Tables } from "../../web/test/made.ts";
import { bookOfTables, ECONOMY, id, ids, made, tables, TODAY } from "../../web/test/money-made.ts";
import { convert } from "../../web/test/pefigo.ts";
import { app } from "../app.ts";

interface Series {
  name: string;
  points: { date: string; mean: number; low: number; high: number }[];
}

const { fetch } = globalThis;
afterEach(() => void (globalThis.fetch = fetch));

/** Someone with the made-up household. */
async function home(from: Tables = tables()) {
  const server = start(app);
  const anna = new Person(app, server, "Anna");
  const { economy, entities } = convert(file(from), ECONOMY);
  const all = entities as { type: string; id: string; fields: Fields }[];
  await anna.sync(anna.write("economy", ECONOMY, ECONOMY, { ...economy, name: "Home" }), ...all.map((e) => anna.write(e.type, ECONOMY, e.id, e.fields)));
  const use = <T>(tool: string, args: object = {}) => anna.use<T>(tool, { economy: ECONOMY, ...args });
  return { server, anna, use };
}

const round = (n: number) => Math.round(n * 100) / 100;

test("an agent is told the numbers of the screens", async () => {
  const { anna, use } = await home();
  const h = made();
  assert.deepEqual(await anna.use("list_economies"), { economies: [{ id: ECONOMY, name: "Home", currency: "SEK" }] });
  const overview = await use<any>("get_overview", { today: TODAY });
  assert.deepEqual(overview.net_worth, { total: 140_000, assets: 140_000, liabilities: 0 });
  assert.equal(netWorth(h).total, 140_000);
  assert.deepEqual(overview.accounts.map((a: any) => [a.id, a.name, a.type, a.balance]), accounts(h).map((a) => [a.id, a.name, { Checking: "Everyday", Savings: "Savings" }[a.name] ?? null, a.balance]));
  assert.deepEqual(overview.events.map((e: any) => [e.name, e.date, e.planned]), [["Move", "2027-03-01", true], ["A year off", "2028-01-01", false]]);

  const told = await use<any>("get_budget", { today: TODAY });
  assert.equal(told.total_a_month, round(budget(h).grandTotal));
  assert.deepEqual(told.categories.map((c: any) => [c.name, c.a_month]), budget(h).categories.map((c) => [c.name, round(c.total)]));

  const flows = await use<any>("get_money_flows", { today: TODAY });
  const transfer = (name: string) => flows.transfers.find((t: any) => t.name === name);
  assert.deepEqual(transfer("Rent"), { name: "Rent", from: "Checking", to: null, a_month: 9000, state: "active", amount: 9000, recurrence: "*-*-27", start: "2025-01-01", end: "2027-03-01", category: "Housing", event: null });
  assert.equal(transfer("Saving").share_of_from, 0.1);
  assert.equal(transfer("Streaming").parts.length, 2);
  assert.deepEqual(flows.salaries.map((s: any) => [s.name, s.amount_today]), salaries(h).map((s) => [s.name, 41_000]));
  assert.deepEqual(flows.bill_accounts[0].bills.map((b: any) => [b.name, b.a_month]), [["Power", 800], ["Water", 300]]);
});

test("an agent records balances", async () => {
  const { server, anna, use } = await home();
  const [checking, savings] = [id(ids.checking), id(ids.savings)];
  const record = (balances: object[], date = "2026-06-15") => use<any>("record_balances", { date, balances });
  assert.deepEqual(await record([{ account: checking, amount: 41_000.504 }, { account: savings, amount: -5 }]), {
    date: "2026-06-15",
    recorded: [{ account: checking, name: "Checking", amount: 41_000.5 }, { account: savings, name: "Savings", amount: -5 }],
  });
  assert.equal((await record([{ account: checking, amount: 42_000 }])).recorded[0].replaced, "41000.5");
  const { total, balances } = await use<any>("list_balances", { account: checking });
  assert.deepEqual([total, balances.map((b: any) => [b.date, b.amount])], [2, [["2026-06-15", 42_000], ["2026-06-01", 40_000]]]);
  assert.equal((await use<any>("list_balances", { from: "2026-06-02" })).total, 2);
  assert.equal((await use<any>("get_overview", { today: TODAY })).net_worth.total, 41_995);

  await assert.rejects(record([{ account: "no-such-account", amount: 1 }]), /no account/);
  await assert.rejects(record([{ account: checking, amount: 1 }, { account: checking, amount: 2 }]), /twice/);
  await assert.rejects(record([{ account: checking, amount: 1 }], "2026-02-30"), /no such day/);
  const [bert, eve] = [new Person(app, server, "Bert"), new Person(app, server, "Eve")];
  acceptInvite(server.store, bert.id, createInvite(server.store, anna.id, ECONOMY, VIEWER));
  const change = { economy: ECONOMY, date: TODAY, balances: [{ account: checking, amount: 1 }] };
  await assert.rejects(bert.use("record_balances", change), /not change it/);
  await assert.rejects(eve.use("record_balances", change), /no such economy/);
  await assert.rejects(eve.use("get_overview", { economy: ECONOMY, today: TODAY }), /no such economy/);
  assert.equal((await use<any>("list_balances")).total, 4);
});

test("an agent forecasts, also with events elsewhere", async () => {
  const { use } = await home();
  const forecast = (more: object = {}) => use<{ starts: string; series: Series[] }>("forecast", { today: TODAY, through: "2030-06-15", ...more });
  const usual = await forecast();
  // The day after the latest balance.
  assert.equal(usual.starts, "2026-06-02");
  const [total] = usual.series;
  assert.deepEqual([usual.series.length, total!.name, total!.points.at(-1)!.date], [1, "Net worth", "2030-06-15"]);
  for (const p of total!.points) assert.ok(p.low <= p.mean && p.mean <= p.high, JSON.stringify(p));
  const end = (f: { series: Series[] }) => f.series[0]!.points.at(-1)!.mean;
  // Moving out ends the rent of 9 000 a month, so doing it a year later costs twelve of them.
  const later = await forecast({ events: [{ event: id(ids.move), date: "2028-03-01" }] });
  assert.ok(Math.abs(end(usual) - end(later) - 12 * 9000) < 100, `${end(usual)} ${end(later)}`);
  assert.ok(end(await forecast({ events: [{ event: id(ids.move) }] })) < end(later), "never moving");
  assert.deepEqual((await forecast({ by: "account" })).series.map((s) => s.name).sort(), ["Checking", "Savings"]);
  assert.ok((await forecast({ through: "2027-06-15" })).series[0]!.points.length >= 12, "a point a month");
  await assert.rejects(forecast({ through: TODAY }), /further than today/);
  await assert.rejects(forecast({ through: "2126-01-01" }), /60 years/);
  await assert.rejects(forecast({ events: [{ event: "another-event" }] }), /no event/);
});

/** The same household, with a salary before tax. */
function gross(): Tables {
  const from = tables();
  return { ...from, salary: [{ ...from["salary"]![0]!, ...grossColumns }] };
}

const grossColumns = { is_gross: 1, kommun: "EXEMPELKOMMUN", forsamling: "EXEMPELFÖRSAMLING", church_member: 0 };

test("Skatteverket's tables are read for a salary before tax", async () => {
  const { use } = await home(gross());
  assert.ok(bookOfTables(gross()).salary[0]!.gross);
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.search);
    const year = url.searchParams.get("år");
    const results = url.searchParams.has("kommun")
      ? [{ år: year, "summa, exkl. kyrkoavgift": "30.62", "summa, inkl. kyrkoavgift": "31.5" }]
      : url.searchParams.get("antal dgr") === "30B"
        ? [{ "antal dgr": "30B", "inkomst fr.o.m.": "1", "inkomst t.o.m.": "80000", "kolumn 1": "9000", "kolumn 5": "12000" }]
        : [{ "antal dgr": "30%", "inkomst fr.o.m.": "80001", "inkomst t.o.m.": "", "kolumn 1": "31", "kolumn 5": "40" }];
    return Response.json({ results, resultCount: results.length, offset: 0, limit: 500 });
  }) as typeof globalThis.fetch;
  const salary = async () => (await use<any>("get_money_flows", { today: TODAY })).salaries[0];
  // An agent asks several things at once, before anything has been read.
  const [overview, flows, ahead] = await Promise.all([
    use<any>("get_overview", { today: TODAY }),
    use<any>("get_money_flows", { today: TODAY }),
    use<any>("forecast", { today: TODAY, through: "2027-06-15" }),
  ]);
  assert.deepEqual([overview.month.problem, flows.transfers.problem, flows.salaries[0].problem, ahead.problem], [undefined, undefined, undefined, undefined]);
  assert.equal(new Set(asked).size, asked.length, "nothing is asked twice");
  assert.equal((await salary()).paid_out_today, 32_000);
  const { length } = asked;
  assert.ok(length > 0);
  await salary();
  assert.equal(asked.length, length, "they're kept");
});
