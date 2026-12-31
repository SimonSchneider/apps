// What the fields take when they are typed in, and what is stored then.
import assert from "node:assert/strict";
import { test } from "node:test";
import { file, row } from "./made.ts";
import { convert } from "../src/model/pefigo.ts";
import { maxLength } from "../src/schema.gen.ts";
import { restingAmount } from "../src/ui/fields/said.ts";
import {
  LONGEST,
  certaintyOf,
  compose,
  inWords,
  readAmount,
  readDate,
  readEventDate,
  readNumber,
  readPercent,
  readPercentValue,
  readWhole,
  showAmount,
  showEventDate,
  showNumber,
  showPercent,
  showPercentValue,
  showWhole,
  shownDay,
  storedValue,
} from "../src/ui/fields/stored.ts";
import { dayOf } from "../src/calc/day.ts";

const says = (f: () => unknown, pattern: RegExp) => assert.throws(f, (err: Error) => pattern.test(err.message), `expected an error like ${pattern}`);

test("an amount is typed the Swedish or the plain way", () => {
  assert.equal(readAmount("1 234,50"), "1234.5");
  assert.equal(readAmount("1234.5"), "1234.5");
  assert.equal(readAmount("1\u00a0234\u202f567"), "1234567");
  assert.equal(readAmount("\u2212500"), "-500");
  assert.equal(readAmount("-0,5"), "-0.5");
  assert.equal(readAmount("12e3"), "12000");
});

test("a sum is worked out, and only its result is kept", () => {
  assert.equal(readAmount("500+23*1.23"), "528.29");
  assert.equal(readAmount("500 + 23 × 1,23"), "528.29");
  assert.equal(readAmount("(100+50)*2"), "300");
  assert.equal(readAmount("1 000 ÷ 4"), "250");
  says(() => readAmount("1/0"), /divide by zero/);
  says(() => readAmount("(1+2"), /parenthesis/);
  says(() => readAmount("abc"), /isn’t an amount/);
  says(() => readAmount("1,234.50"), /isn’t an amount/);
  says(() => readAmount("1e308*10"), /too large/);
});

test("nothing typed is 0 as in pefigo, or nothing where the field may be empty", () => {
  assert.equal(readAmount(""), "0");
  assert.equal(readAmount("  "), "0");
  assert.equal(readAmount("", true), "");
  assert.equal(readNumber(""), 0);
  assert.equal(readNumber(" ", true), null);
});

test("an uncertain amount is stored exactly as an import writes it", () => {
  assert.equal(readAmount("normal(500 000; 25 000)"), "normal(500000,25000)");
  assert.equal(readAmount("normal(500000,25000)"), "normal(500000,25000)");
  assert.equal(readAmount("Normal( 1 000,5 ; 2,25 )"), "normal(1000.5,2.25)");
  assert.equal(readAmount("uniform(1000;2000)"), "uniform(1000,2000)");
  assert.equal(readAmount("uniform(0.5,1.5)"), "uniform(0.5,1.5)");
  assert.equal(readAmount("uniform(100+50; 2*100)"), "uniform(150,200)");
  assert.equal(readAmount("fixed(12,5)"), "12.5");
  says(() => readAmount("normal(100; 0)"), /above zero/);
  says(() => readAmount("normal(100; -5)"), /above zero/);
  says(() => readAmount("uniform(5; 5)"), /lowest below the highest/);
  says(() => readAmount("uniform(1,5,2,5)"), /with a ; between/);
  says(() => readAmount("normal(100)"), /with a ; between/);
  says(() => readAmount("normal(a; b)"), /isn’t an amount/);
});

test("what an import stores and what is typed are the same text", () => {
  // The import keeps pefigo's fixed(…) as a number alone, and the others as they are.
  const stored = ["fixed(1234.5)", "normal(500000,25000)", "uniform(-10.5,20)"];
  const tables = { account: [row.account("acc1")], account_snapshot: stored.map((balance, i) => row.snapshot("acc1", 20000 + i, balance)) };
  const converted = convert(file(tables), "00000000-0000-4000-8000-000000000001");
  const amounts = converted.entities.filter((e) => e.type === "balance").map((e) => e.fields["amount"] as string);
  assert.deepEqual(amounts.sort(), ["1234.5", "normal(500000,25000)", "uniform(-10.5,20)"]);
  for (const amount of amounts) assert.equal(readAmount(showAmount(amount)), amount);
});

test("a stored amount shows the Swedish way", () => {
  assert.equal(showAmount("1234.5"), "1 234,5");
  assert.equal(showAmount("-1234567"), "-1 234 567");
  assert.equal(showAmount("0"), "0");
  assert.equal(showAmount(""), "");
  assert.equal(showAmount("normal(500000,25000)"), "normal(500 000; 25 000)");
  assert.equal(showAmount("uniform(0.5,1.5)"), "uniform(0,5; 1,5)");
  // What an import couldn't read stays as it is, to be corrected.
  assert.equal(showAmount("triangle(1,2,3)"), "triangle(1,2,3)");
  assert.equal(showNumber(null), "");
  assert.equal(showNumber(57300), "57 300");
  assert.equal(showNumber(0.1 + 0.2), "0,30000000000000004");
});

test("an amount that is a number takes a sum but nothing uncertain", () => {
  assert.equal(readNumber("76 200"), 76200);
  assert.equal(readNumber("7*8"), 56);
  assert.equal(readNumber("1 234,50"), 1234.5);
  says(() => readNumber("normal(1; 2)"), /can’t be uncertain/);
});

test("percent is typed as percent and stored as a fraction", () => {
  assert.equal(readPercent("5"), 0.05);
  assert.equal(readPercent("5,5"), 0.055);
  assert.equal(readPercent("99.9"), 0.999);
  assert.equal(readPercent("1,25"), 0.0125);
  assert.equal(readPercent("-2"), -0.02);
  assert.equal(readPercent(""), 0);
  assert.equal(readPercent("", true), null);
  says(() => readPercent("five"), /isn’t a percentage/);
  says(() => readPercent("5+5"), /isn’t a percentage/);
  assert.equal(showPercent(0.055), "5,5");
  assert.equal(showPercent(0.07), "7");
  assert.equal(showPercent(0.0125), "1,25");
  assert.equal(showPercent(null), "");
  for (const typed of ["5", "5,5", "1,25", "12,345", "0", "-3"]) assert.equal(showPercent(readPercent(typed)), typed);
});

test("an uncertain rate is typed in percent too", () => {
  assert.equal(readPercentValue("7"), "0.07");
  assert.equal(readPercentValue("normal(7; 15)"), "normal(0.07,0.15)");
  assert.equal(readPercentValue("uniform(2,5; 4)"), "uniform(0.025,0.04)");
  assert.equal(readPercentValue("", true), "");
  assert.equal(readPercentValue(""), "0");
  assert.equal(showPercentValue("0.07"), "7");
  assert.equal(showPercentValue("normal(0.07,0.15)"), "normal(7; 15)");
  assert.equal(showPercentValue(""), "");
  says(() => readPercentValue("normal(7; 0)"), /above zero/);
});

test("an uncertain value is said in words", () => {
  const kr = (n: number) => `${n} kr`;
  assert.equal(inWords(storedValue("normal(500,25)"), kr), "Usually around 500 kr: two times out of three between 475 kr and 525 kr.");
  assert.equal(inWords(storedValue("uniform(1,2)"), kr), "Anywhere between 1 kr and 2 kr, each as likely as the other.");
  assert.equal(inWords(storedValue("1234"), kr), undefined);
  assert.equal(inWords(storedValue(""), kr), undefined);
  assert.equal(inWords(storedValue("nonsense"), kr), undefined);
});

test("the helper writes normal and uniform from a choice and two numbers", () => {
  assert.equal(certaintyOf(storedValue("normal(1,2)")), "about");
  assert.equal(certaintyOf(storedValue("uniform(1,2)")), "between");
  assert.equal(certaintyOf(storedValue("12")), "exact");
  assert.equal(certaintyOf(undefined), "exact");
  assert.equal(readAmount(compose("about", "500 000", "25 000,5")), "normal(500000,25000.5)");
  assert.equal(readAmount(compose("between", "1,5", "2,5")), "uniform(1.5,2.5)");
  assert.equal(readAmount(compose("exact", " 12 ", "ignored")), "12");
  assert.equal(readPercentValue(compose("about", "7", "15")), "normal(0.07,0.15)");
});

test("a whole number, with k and m where the field takes them", () => {
  assert.equal(readWhole("5000"), 5000);
  assert.equal(readWhole("5 000"), 5000);
  assert.equal(readWhole("-3"), -3);
  assert.equal(readWhole(""), 0);
  assert.equal(readWhole("", { optional: true }), null);
  assert.equal(readWhole("5k", { human: true }), 5000);
  assert.equal(readWhole("2M", { human: true }), 2_000_000);
  says(() => readWhole("5k"), /isn’t a whole number/);
  says(() => readWhole("1.5"), /isn’t a whole number/);
  says(() => readWhole("1,5", { human: true }), /such as 5000 or 5k/);
  says(() => readWhole("50", { min: 100, max: 100_000 }), /between 100 and 100 000/);
  says(() => readWhole("200k", { human: true, min: 100, max: 100_000 }), /between 100 and 100 000/);
  says(() => readWhole("-1", { min: 0 }), /at least 0/);
  says(() => readWhole("9", { max: 7 }), /at most 7/);
  assert.equal(showWhole(10000), "10 000");
  assert.equal(showWhole(null), "");
});

test("a plain date", () => {
  assert.equal(readDate("2027-09-30"), "2027-09-30");
  assert.equal(readDate("", true), "");
  says(() => readDate(""), /Choose a date/);
  says(() => readDate("2027-02-30"), /isn’t a date/);
  says(() => readDate("30/9/2027"), /isn’t a date/);
});

test("a date in an Event is days after it, and outside one a date", () => {
  const event = { date: "2027-03-01" };
  assert.deepEqual(readEventDate("+20", event), { date: "", offset: 20 });
  assert.deepEqual(readEventDate("-5", event), { date: "", offset: -5 });
  assert.deepEqual(readEventDate("\u22125", event), { date: "", offset: -5 });
  assert.deepEqual(readEventDate("20", event), { date: "", offset: 20 });
  assert.deepEqual(readEventDate("2027-03-21", event), { date: "", offset: 20 });
  assert.deepEqual(readEventDate("2027-02-24", event), { date: "", offset: -5 });
  // Nothing typed is the Event's own date, as in pefigo, or no date where there may be none.
  assert.deepEqual(readEventDate("", event), { date: "", offset: 0 });
  assert.deepEqual(readEventDate("", event, true), { date: "", offset: null });
  assert.deepEqual(readEventDate("2027-03-21", undefined), { date: "2027-03-21", offset: null });
  assert.deepEqual(readEventDate("", undefined, true), { date: "", offset: null });
  says(() => readEventDate("+20", undefined), /need an Event/);
  says(() => readEventDate("", undefined), /Choose a date/);
  says(() => readEventDate("soon", event), /neither a date/);
  says(() => readEventDate("1.5", event), /neither a date/);
  says(() => readEventDate("soon", undefined), /isn’t a date/);
});

test("a date in an Event shows its days, and the day they come to", () => {
  const event = { date: "2027-03-01" };
  assert.equal(showEventDate({ date: "", offset: 20 }, event), "+20");
  assert.equal(showEventDate({ date: "", offset: -5 }, event), "-5");
  assert.equal(showEventDate({ date: "", offset: 0 }, event), "+0");
  assert.equal(showEventDate({ date: "", offset: null }, event), "");
  assert.equal(showEventDate({ date: "2027-03-21", offset: null }, undefined), "2027-03-21");
  assert.equal(shownDay({ date: "", offset: 20 }, event), dayOf("2027-03-21"));
  assert.equal(shownDay({ date: "", offset: null }, event), undefined);
  assert.equal(shownDay({ date: "2027-03-21", offset: null }, undefined), dayOf("2027-03-21"));
  assert.equal(shownDay({ date: "", offset: null }, undefined), undefined);
  // Reading what is shown gives what was stored.
  for (const offset of [20, -5, 0]) assert.deepEqual(readEventDate(showEventDate({ date: "", offset }, event), event), { date: "", offset });
});

test("a value whose stored text is longer than its field takes is refused, with the reason", () => {
  // 1e200 is a number, and is stored with all of its 201 digits.
  says(() => readAmount("1e200"), /^That number is too long to keep\.$/);
  says(() => readAmount("1e200", true), /too long to keep/);
  says(() => readPercentValue("1e200"), /too long to keep/);
  // Two numbers that each fit can be too long together.
  const sixty = "1".repeat(60);
  assert.equal(readAmount(sixty).length, 60);
  says(() => readAmount(`uniform(${sixty}; ${sixty}1)`), /too long to keep/);
  // Exactly as long as the field takes is kept, and a field can take less.
  assert.equal(readAmount("1".padEnd(LONGEST, "0")).length, LONGEST);
  says(() => readAmount("1".padEnd(LONGEST + 1, "0")), /too long to keep/);
  assert.equal(readAmount("12345", false, 5), "12345");
  says(() => readAmount("123456", false, 5), /too long to keep/);
  says(() => readPercentValue("12,5", false, 4), /too long to keep/);
  // A value that is stored as a number has no text to be too long.
  assert.equal(readNumber("1e200"), 1e200);
});

test("the usual longest text is what every amount and rate of the schema takes", () => {
  const texts = { ...maxLength } as Record<string, Record<string, number>>;
  const found: string[] = [];
  for (const [type, fields] of Object.entries(texts)) {
    for (const [field, longest] of Object.entries(fields)) {
      if (!["amount", "rate", "volatility"].includes(field)) continue;
      found.push(`${type}.${field}`);
      assert.equal(longest, LONGEST, `${type}.${field}`);
    }
  }
  assert.deepEqual(found.sort(), ["balance.amount", "billAmount.amount", "growth.rate", "growth.volatility", "salaryAmount.amount", "transfer.amount"]);
});

test("a compact field shows a stored amount as a list does while nobody types", () => {
  assert.equal(restingAmount(""), "");
  assert.equal(restingAmount("12500.5"), "12 500,5");
  assert.equal(restingAmount("-2000000"), "\u22122 000 000");
  // An uncertain one is its mean.
  assert.equal(restingAmount("normal(150000,20000)").replace(/\s/g, " "), "≈ 150 000");
  assert.equal(restingAmount("uniform(90000,110000)").replace(/\s/g, " "), "≈ 100 000");
  // What can't be read stays as it is.
  assert.equal(restingAmount("a lot"), "a lot");
});
