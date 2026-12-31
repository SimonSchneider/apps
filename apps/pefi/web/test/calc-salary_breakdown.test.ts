import { adjustedGross, salaryBreakdown, type Adjustments } from "../src/calc/salary.ts";
import { taxLookup } from "../src/calc/tax.ts";
import { keys, num, numbers, same, sameBreakdown, table31, vectors } from "./calc-vectors.ts";

const file = vectors("salary_breakdown");

const lookup31 = taxLookup(table31());

file.section("breakdown", (vector) => {
  const v = keys<{ gross: unknown; params: unknown; adjusted_gross: unknown; breakdown: unknown }>(vector, ["gross", "params", "adjusted_gross", "breakdown"]);
  const p = numbers(v.params, 8) as [number, number, number, number, number, number, number, number];
  const adjustments: Adjustments = {
    vacationDays: p[0],
    sickDaysPerOccasion: p[1],
    sickOccasions: p[2],
    vabDays: p[3],
    parentalSjukDays: p[4],
    parentalLagstaDays: p[5],
    parentalSkippedWorkDays: p[6],
    prisbasbelopp: p[7],
  };
  same(adjustedGross(num(v.gross), adjustments), v.adjusted_gross, "adjusted_gross");
  sameBreakdown(salaryBreakdown(num(v.gross), adjustments, lookup31), v.breakdown);
});

file.done();
