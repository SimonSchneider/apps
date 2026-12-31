import { sickPayDeduction, vabDeduction, vacationSupplement } from "../src/calc/salary.ts";
import { numbers, same, vectors } from "./calc-vectors.ts";

const file = vectors("salary_adjustments");

file.section("vacation_supplement", (vector) => {
  const [gross, days, supplement] = numbers(vector, 3) as [number, number, number];
  same(vacationSupplement(gross, days), supplement);
});

file.section("sick_pay_deduction", (vector) => {
  const [gross, daysPerOccasion, occasions, prisbasbelopp, deduction] = numbers(vector, 5) as [number, number, number, number, number];
  same(sickPayDeduction(gross, daysPerOccasion, occasions, prisbasbelopp), deduction);
});

file.section("vab_deduction", (vector) => {
  const [gross, days, prisbasbelopp, deduction] = numbers(vector, 4) as [number, number, number, number];
  same(vabDeduction(gross, days, prisbasbelopp), deduction);
});

file.done();
