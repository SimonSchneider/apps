import { itp1Pension } from "../src/calc/pension.ts";
import { numbers, same, vectors } from "./calc-vectors.ts";

const file = vectors("itp1_pension");

file.section("itp1", (vector) => {
  const [gross, inkomstbasbelopp, pension] = numbers(vector, 3) as [number, number, number];
  same(itp1Pension(gross, inkomstbasbelopp), pension);
});

file.done();
