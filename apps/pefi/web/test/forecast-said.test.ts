// How a forecast's state is said: how far it is, how long it took, and what
// to do when there is none.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Forecast } from "../src/forecast/follow.ts";
import type { Points } from "../src/forecast/job.ts";
import { missingSaid, problemOf, progressSaid, took, when } from "../src/forecast/said.ts";

const nb = (text: string) => text.replaceAll("\u00a0", " ");

test("how long it took: tenths of a second, then seconds, then minutes", () => {
  assert.deepEqual([40, 449, 9940, 9960, 12_400, 59_400, 59_600, 65_000, 120_000].map((ms) => nb(took(ms))), ["0,0 s", "0,4 s", "9,9 s", "10 s", "12 s", "59 s", "1 min", "1 min 5 s", "2 min"]);
});

test("when it was kept: the time of today, and the day before that", () => {
  const now = new Date(2026, 11, 31, 18, 0);
  assert.equal(when(new Date(2026, 11, 31, 9, 5).getTime(), now), "09:05");
  assert.equal(nb(when(new Date(2026, 11, 30, 23, 59).getTime(), now)), "30 Dec 23:59");
  assert.equal(nb(when(new Date(2025, 0, 2, 7, 0).getTime(), now)), "2 Jan 2025 07:00");
});

const days = [20820, 20850, 20880, 20910];
const points = (more: Partial<Points>): Points => ({ days, series: [], reported: 4, samples: 2000, of: 2000, done: true, ...more });
const forecast = (more: Partial<Forecast>): Forecast => ({ running: false, progress: 0, again: false, kept: false, missing: [], retry: () => {}, ...more });

test("a forecast says how far it is, and when it is done what it is made of and how long that took here", () => {
  assert.equal(progressSaid(forecast({ running: true })), "Working out the forecast…");
  // Following futures, every result is whole and has more of them.
  assert.equal(nb(progressSaid(forecast({ running: true, points: points({ samples: 512, of: 10000, done: false }) }))!), "Working it out: 512 of 10 000 futures");
  // Redrawing, it grows day by day.
  assert.equal(progressSaid(forecast({ running: true, points: points({ reported: 1, done: false }) })), "Working it out: 1 of 4 days");
  // The result of earlier data stays while the next is worked out.
  assert.equal(progressSaid(forecast({ running: true, again: true, points: points({}) })), "Working it out again…");
  assert.equal(nb(progressSaid(forecast({ points: points({}), tookMs: 1234 }))!), "2 000 futures in 1,2 s on this device");
  const at = new Date(2020, 0, 2, 7, 0).getTime();
  assert.equal(nb(progressSaid(forecast({ points: points({}), tookMs: 1234, kept: true, at }))!), "2 000 futures in 1,2 s on this device, kept from 2 Jan 2020 07:00");
  // Nothing for one that failed, which has its own note, or that has no days.
  assert.equal(progressSaid(forecast({ error: "no", points: points({}), tookMs: 5 })), undefined);
  assert.equal(progressSaid(forecast({ points: points({ days: [], reported: 0 }), tookMs: 5 })), undefined);
});

const home = { kommun: "NORDVIK", forsamling: "NORDVIKS", churchMember: false };

test("what is missing of Skatteverket's data is named in a few words", () => {
  assert.equal(missingSaid([{ home, year: 2026 }]), "the tax rate of 2026");
  assert.equal(missingSaid([{ home, year: 2027 }, { home, year: 2026 }, { home: { kommun: "A", forsamling: "B", churchMember: true }, year: 2026 }]), "the tax rate of 2026 and 2027");
  assert.equal(missingSaid([{ table: 32, year: 2027 }, { home, year: 2026 }, { table: 31, year: 2026 }]), "the tax rate of 2026, tax table 31 of 2026 and tax table 32 of 2027");
  // A table that is here without the column that föräldrapenning is taxed by, as the Salary's own page says it.
  assert.equal(missingSaid([{ table: 32, year: 2026, column: 5 }]), "tax table 32 of 2026 for föräldrapenning (column 5)");
  assert.equal(missingSaid([{ table: 32, year: 2027, column: 5 }, { table: 31, year: 2026 }]), "tax table 31 of 2026 and tax table 32 of 2027 for föräldrapenning (column 5)");
  // Asked for twice it is said once, and a table that is missing as a whole comes with every column.
  assert.equal(missingSaid([{ table: 32, year: 2026, column: 5 }, { table: 32, year: 2026, column: 5 }]), "tax table 32 of 2026 for föräldrapenning (column 5)");
  assert.equal(missingSaid([{ table: 32, year: 2026, column: 5 }, { table: 32, year: 2026 }, { table: 32, year: 2026 }]), "tax table 32 of 2026");
  assert.deepEqual(problemOf("loading the Forecast: kolumn 5 of tax table 32 of 2026, which föräldrapenning is taxed by, isn't on this device yet", [{ table: 32, year: 2026, column: 5 }], false), {
    text: "Fetching tax table 32 of 2026 for föräldrapenning (column 5) from Skatteverket, which a gross Salary needs. The forecast is worked out when it is here.",
  });
});

test("a forecast that can't be worked out says what to do about it", () => {
  // A tax table that isn't here: it is fetched, or will be when the device is online again.
  const fetching = problemOf("loading the Forecast: tax table 32 of 2026 isn't on this device yet", [{ table: 32, year: 2026 }], false);
  assert.deepEqual(fetching, { text: "Fetching tax table 32 of 2026 from Skatteverket, which a gross Salary needs. The forecast is worked out when it is here." });
  const offline = problemOf("loading the Forecast: tax table 32 of 2026 isn't on this device yet", [{ table: 32, year: 2026 }], true);
  assert.match(offline.text, /^A gross Salary needs tax table 32 of 2026 from Skatteverket, and it isn’t on this device yet\. It is fetched the next time the device is online/);
  assert.equal(offline.retry, true);
});

test("what is wrong is said in plain words with where to put it right, and pefigo's chain of what it was doing stays out of it", () => {
  const rate = problemOf("loading the Forecast: generating bill transfer templates: converting Bill Amounts in USD: no exchange rate from USD to SEK", [], false);
  assert.deepEqual(rate, { text: "The forecast can’t be worked out: a Bill is in USD, and there is no exchange rate from USD to SEK yet.", link: { href: "/more/currency", text: "Exchange rates" } });
  assert.deepEqual(problemOf("no exchange rate for USD", [], false), { text: "The forecast can’t be worked out: a Bill is in a currency that has no exchange rate yet.", link: { href: "/more/currency", text: "Exchange rates" } });
  assert.deepEqual(problemOf("the stored Forecast Settings: bad", [], false), { text: "The forecast can’t be worked out: the days in the Forecast settings aren’t a date pattern.", link: { href: "/more/forecast", text: "Forecast settings" } });
  // A gross Salary that can't be taxed is named, and the link leads to the Salaries.
  const none = problemOf('loading the Forecast: generating salary transfer templates: salary "Harbor \\"Design\\"": no tax data for NORDVIK, NORDVIKS in 2025 or 2024: no tax rate found for NORDVIK/NORDVIKS/2025\nno tax rate found for NORDVIK/NORDVIKS/2024', [], false);
  assert.deepEqual(none, {
    text: "The forecast can’t be worked out. The gross Salary Harbor \"Design\" can’t be taxed: Skatteverket has no tax table for its kommun and församling, neither for the year nor for the year before.",
    link: { href: "/money/salaries", text: "Salaries" },
  });
  assert.deepEqual(problemOf("no tax rate found for NORDVIK/NORDVIKS/2025", [], false).link, { href: "/money/salaries", text: "Salaries" });
  const place = problemOf('loading transfer schedule: generating salary transfer templates: salary "Acme": no kommun and församling to look up its tax in', [], false);
  assert.deepEqual(place, { text: "The forecast can’t be worked out. The gross Salary Acme has no kommun and församling yet, and it is taxed by their table.", link: { href: "/money/salaries", text: "Salaries" } });
  // A recurrence that isn't a date pattern leads to the thing that has it.
  assert.deepEqual(problemOf('loading the Forecast: salary abc has invalid recurrence "monthly"', [], false), { text: "The forecast can’t be worked out. A Salary recurs on days that aren’t a date pattern.", link: { href: "/money/salaries/abc", text: "Open the Salary" } });
  assert.deepEqual(problemOf('bill account b1 has invalid recurrence ""', [], false).link, { href: "/money/bills/b1", text: "Open the Bill account" });
  assert.deepEqual(problemOf('transfer template t1 has invalid recurrence "x"', [], false).link, { href: "/money/transfers/t1", text: "Open the transfer" });
  // What has no plain words says so, and keeps pefigo's text for whoever wants to read it.
  assert.deepEqual(problemOf("something else", [], false), { text: "The forecast can’t be worked out, because of something that is stored.", detail: "something else", retry: true });
});

test("the screens of Money say the same of what they can't work out", () => {
  const transfers = { name: "The transfers", several: true };
  assert.equal(problemOf("loading transfer schedule: generating bill transfer templates: converting Bill Amounts in USD: no exchange rate from USD to SEK", [], false, transfers).text, "The transfers can’t be worked out: a Bill is in USD, and there is no exchange rate from USD to SEK yet.");
  assert.equal(problemOf("tax table 32 of 2026 isn't on this device yet", [{ table: 32, year: 2026 }], false, transfers).text, "Fetching tax table 32 of 2026 from Skatteverket, which a gross Salary needs. The transfers are worked out when it is here.");
  assert.equal(
    problemOf("tax table 32 of 2026 isn't on this device yet", [{ table: 32, year: 2026 }], true, { name: "The budget" }).text,
    "A gross Salary needs tax table 32 of 2026 from Skatteverket, and it isn’t on this device yet. It is fetched the next time the device is online, and the budget is worked out then.",
  );
});
