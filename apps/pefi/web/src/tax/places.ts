// The kommuner and församlingar to choose from where a Salary is taxed.
import { latestRates } from "platform/swe/skatteverket.ts";

/**
 * Every kommun with its församlingar, as Skatteverket spells them, which is
 * how a Salary has to store them. They're this year's, kept on the device for
 * a week, and in pefigo's order, by code point: Ä comes before Å.
 */
export async function places(): Promise<Map<string, string[]>> {
  const { rates } = await latestRates();
  return new Map(
    Object.keys(rates)
      .sort()
      .map((kommun) => [kommun, [...new Set(rates[kommun]!.map((f) => f.forsamling))].sort()]),
  );
}
