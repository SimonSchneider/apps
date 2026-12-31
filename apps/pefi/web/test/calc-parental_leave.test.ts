import { fullLeaveBreakdown, fullLeaveCompensation, partialLeaveDeduction } from "../src/calc/leave.ts";
import { keys, num, numbers, same, sameBreakdown, vectors } from "./calc-vectors.ts";

const file = vectors("parental_leave");

file.section("partial_deduction", (vector) => {
  const [gross, sjukDays, lagstaDays, skippedWorkDays, prisbasbelopp, deduction] = numbers(vector, 6) as [number, number, number, number, number, number];
  same(partialLeaveDeduction(gross, sjukDays, lagstaDays, skippedWorkDays, prisbasbelopp), deduction);
});

file.section("full_compensation", (vector) => {
  const [gross, sjukDaysPerWeek, prisbasbelopp, compensation] = numbers(vector, 4) as [number, number, number, number];
  same(fullLeaveCompensation(gross, sjukDaysPerWeek, prisbasbelopp), compensation);
});

// pefigo does not tax a month of full parental leave. pefi is to tax it, and these vectors will differ then, on purpose.
file.section("full_breakdown", (vector) => {
  const v = keys<{ gross: unknown; sjuk_days_per_week: unknown; prisbasbelopp: unknown; breakdown: unknown }>(vector, ["gross", "sjuk_days_per_week", "prisbasbelopp", "breakdown"]);
  sameBreakdown(fullLeaveBreakdown(num(v.gross), num(v.sjuk_days_per_week), num(v.prisbasbelopp)), v.breakdown);
});

file.done();
