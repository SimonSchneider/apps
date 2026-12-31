import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amount,
  amountRange,
  axisAmounts,
  compactAmount,
  dayMonth,
  duration,
  fromToday,
  fullDate,
  longDate,
  monthName,
  monthYear,
  num,
  percent,
  shortDate,
  shortMonthYear,
  signedAmount,
  signedPercent,
  unit,
  yearOf,
} from "../src/ui/format.ts";

// The texts are compared character by character: \u00a0 is a no-break space and \u2212 a minus sign.

test("numbers are grouped in threes with no-break spaces, and have a decimal comma", () => {
  assert.equal(num(0), "0");
  assert.equal(num(999), "999");
  assert.equal(num(1234), "1\u00a0234");
  assert.equal(num(1234567), "1\u00a0234\u00a0567");
  assert.equal(num(1234.5, 1), "1\u00a0234,5");
  assert.equal(num(0.125, 2), "0,13");
  assert.equal(num(-1234), "\u22121\u00a0234");
  assert.equal(num(NaN), "–");
  assert.equal(num(Infinity), "–");
});

test("rounding is half away from zero, as in pefigo, and never leaves a minus before zero", () => {
  assert.equal(num(0.5), "1");
  assert.equal(num(2.5), "3");
  assert.equal(num(-2.5), "\u22123");
  assert.equal(num(-0.4), "0");
  assert.equal(num(-0), "0");
  assert.equal(num(-0.04, 1), "0,0");
  assert.equal(amount(-0.3), "0\u00a0kr");
});

test("amounts are whole kronor", () => {
  assert.equal(amount(1234567), "1\u00a0234\u00a0567\u00a0kr");
  assert.equal(amount(1234567.49), "1\u00a0234\u00a0567\u00a0kr");
  assert.equal(amount(-500), "\u2212500\u00a0kr");
  assert.equal(amount(0), "0\u00a0kr");
  assert.equal(amount(NaN), "–");
});

test("other currencies have their sign after the number", () => {
  assert.equal(amount(12, "EUR"), "12\u00a0€");
  assert.equal(amount(1200, "USD"), "1\u00a0200\u00a0$");
  assert.equal(amount(99, "GBP"), "99\u00a0£");
  assert.equal(amount(99, "NOK"), "99\u00a0NOK");
  assert.equal(amount(99, "SEK"), "99\u00a0kr");
  assert.equal(amount(99, ""), "99\u00a0kr");
  assert.equal(unit(), "kr");
  assert.equal(unit("EUR"), "€");
});

test("a change has its sign", () => {
  assert.equal(signedAmount(12300), "+12\u00a0300\u00a0kr");
  assert.equal(signedAmount(-12300), "\u221212\u00a0300\u00a0kr");
  assert.equal(signedAmount(0), "0\u00a0kr");
  assert.equal(signedAmount(0.4), "0\u00a0kr");
  assert.equal(signedAmount(15, "EUR"), "+15\u00a0€");
});

test("compact amounts are in full below 10 000 and then have three digits at most", () => {
  assert.equal(compactAmount(0), "0\u00a0kr");
  assert.equal(compactAmount(950), "950\u00a0kr");
  assert.equal(compactAmount(9500), "9\u00a0500\u00a0kr");
  assert.equal(compactAmount(10000), "10\u00a0tkr");
  assert.equal(compactAmount(12500), "12,5\u00a0tkr");
  assert.equal(compactAmount(12449), "12,4\u00a0tkr");
  assert.equal(compactAmount(99949), "99,9\u00a0tkr");
  assert.equal(compactAmount(99950), "100\u00a0tkr");
  assert.equal(compactAmount(350000), "350\u00a0tkr");
  assert.equal(compactAmount(999499), "999\u00a0tkr");
  assert.equal(compactAmount(999500), "1\u00a0mkr");
  assert.equal(compactAmount(1234567), "1,2\u00a0mkr");
  assert.equal(compactAmount(12345678), "12,3\u00a0mkr");
  assert.equal(compactAmount(123456789), "123\u00a0mkr");
  assert.equal(compactAmount(2100000000), "2,1\u00a0mdkr");
  assert.equal(compactAmount(-1250000), "\u22121,3\u00a0mkr");
  assert.equal(compactAmount(-350000), "\u2212350\u00a0tkr");
  assert.equal(compactAmount(NaN), "–");
});

test("compact amounts in other currencies", () => {
  assert.equal(compactAmount(950, "EUR"), "950\u00a0€");
  assert.equal(compactAmount(350000, "EUR"), "350\u00a0TEUR");
  assert.equal(compactAmount(1234567, "EUR"), "1,2\u00a0MEUR");
  assert.equal(compactAmount(2100000000, "USD"), "2\u00a0100\u00a0MUSD");
});

test("an axis has one unit, and the decimals its step needs", () => {
  const millions = axisAmounts([-500000, 0, 500000, 1000000, 1500000]);
  assert.deepEqual([-500000, 0, 500000, 1000000, 1500000].map(millions), ["\u22120,5\u00a0mkr", "0", "0,5\u00a0mkr", "1,0\u00a0mkr", "1,5\u00a0mkr"]);
  const quarters = axisAmounts([0, 250000, 500000, 750000, 1000000]);
  assert.equal(quarters(250000), "0,25\u00a0mkr");
  const thousands = axisAmounts([0, 20000, 40000, 60000]);
  assert.deepEqual([0, 20000, 60000].map(thousands), ["0", "20\u00a0tkr", "60\u00a0tkr"]);
  const small = axisAmounts([0, 2000, 4000, 6000, 8000]);
  assert.deepEqual([0, 2000, 8000].map(small), ["0", "2\u00a0000\u00a0kr", "8\u00a0000\u00a0kr"]);
  const billions = axisAmounts([0, 1e9, 2e9]);
  assert.equal(billions(2e9), "2\u00a0mdkr");
  const euros = axisAmounts([0, 1e9, 2e9], "EUR");
  assert.equal(euros(2e9), "2\u00a0000\u00a0MEUR");
  assert.equal(axisAmounts([0])(0), "0");
});

test("a range has its unit once", () => {
  assert.equal(amountRange(9200000, 13000000), "9,2–13\u00a0mkr");
  assert.equal(amountRange(350000, 1200000), "0,35–1,2\u00a0mkr");
  assert.equal(amountRange(4127000, 9816000), "4,13–9,82\u00a0mkr");
  assert.equal(amountRange(120000, 480000), "120–480\u00a0tkr");
  assert.equal(amountRange(950, 2400), "950–2\u00a0400\u00a0kr");
  assert.equal(amountRange(0, 2400), "0–2\u00a0400\u00a0kr");
  assert.equal(amountRange(-2500000, -1200000), "\u22122,5 to \u22121,2\u00a0mkr");
  assert.equal(amountRange(-50000, 250000), "\u221250 to 250\u00a0tkr");
  assert.equal(amountRange(1200000, 3400000, "EUR"), "1,2–3,4\u00a0MEUR");
  assert.equal(amountRange(NaN, 1), "–");
});

test("percent comes from a fraction", () => {
  assert.equal(percent(0.05), "5\u00a0%");
  assert.equal(percent(1), "100\u00a0%");
  assert.equal(percent(0.0525), "5\u00a0%");
  assert.equal(percent(0.0525, 2), "5,25\u00a0%");
  assert.equal(percent(0.05, 2), "5\u00a0%");
  assert.equal(percent(0.025, 2), "2,5\u00a0%");
  assert.equal(percent(0.1, 1), "10\u00a0%");
  assert.equal(percent(-0.031, 1), "\u22123,1\u00a0%");
  assert.equal(percent(NaN), "–");
  assert.equal(signedPercent(0.025, 1), "+2,5\u00a0%");
  assert.equal(signedPercent(-0.01), "\u22121\u00a0%");
  assert.equal(signedPercent(0), "0\u00a0%");
});

test("dates come from the stored text", () => {
  assert.equal(shortDate("2026-12-31"), "31\u00a0Dec\u00a02026");
  assert.equal(shortDate("2026-01-01"), "1\u00a0Jan\u00a02026");
  assert.equal(dayMonth("2026-05-09"), "9\u00a0May");
  assert.equal(longDate("2026-12-31"), "31 December 2026");
  assert.equal(fullDate("2026-12-31"), "Thursday 31 December 2026");
  assert.equal(fullDate("2024-02-29"), "Thursday 29 February 2024");
  assert.equal(monthYear("2026-09-15"), "September 2026");
  assert.equal(shortMonthYear("2026-09-15"), "Sep\u00a02026");
  assert.equal(yearOf("2026-09-15"), "2026");
  assert.equal(monthName(3), "March");
  assert.equal(monthName(3, true), "Mar");
});

test("what isn't a date comes back as it is", () => {
  assert.equal(shortDate(""), "");
  assert.equal(shortDate("2026-13-01"), "2026-13-01");
  assert.equal(longDate("soon"), "soon");
  assert.equal(duration("soon", "2026-01-01"), "–");
});

test("a date doesn't depend on the time zone", () => {
  const before = process.env.TZ;
  for (const tz of ["America/Los_Angeles", "Pacific/Auckland", "Europe/Stockholm"]) {
    process.env.TZ = tz;
    assert.equal(shortDate("2026-01-01"), "1\u00a0Jan\u00a02026");
    assert.equal(fullDate("2026-01-01"), "Thursday 1 January 2026");
  }
  process.env.TZ = before;
});

test("durations follow the calendar", () => {
  assert.equal(duration("2026-12-31", "2026-12-31"), "0\u00a0days");
  assert.equal(duration("2026-12-30", "2026-12-31"), "1\u00a0day");
  assert.equal(duration("2026-12-01", "2026-12-31"), "30\u00a0days");
  assert.equal(duration("2026-12-01", "2027-01-01"), "1\u00a0month");
  assert.equal(duration("2026-01-31", "2026-02-28"), "1\u00a0month");
  assert.equal(duration("2026-01-31", "2026-02-27"), "27\u00a0days");
  assert.equal(duration("2026-01-15", "2026-04-20"), "3\u00a0months");
  assert.equal(duration("2026-01-15", "2027-01-14"), "11\u00a0months");
  assert.equal(duration("2026-01-15", "2027-01-15"), "1\u00a0year");
  assert.equal(duration("2026-01-15", "2027-05-20"), "1\u00a0year 4\u00a0months");
  assert.equal(duration("2026-12-31", "2056-12-31"), "30\u00a0years");
  assert.equal(duration("2024-02-29", "2025-02-28"), "1\u00a0year");
  assert.equal(duration("2027-05-20", "2026-01-15"), "1\u00a0year 4\u00a0months");
});

test("a date seen from today", () => {
  assert.equal(fromToday("2026-12-31", "2026-12-31"), "today");
  assert.equal(fromToday("2026-12-31", "2027-01-03"), "in\u00a03\u00a0days");
  assert.equal(fromToday("2026-12-31", "2029-03-31"), "in\u00a02\u00a0years 3\u00a0months");
  assert.equal(fromToday("2026-12-31", "2026-10-31"), "2\u00a0months ago");
});
