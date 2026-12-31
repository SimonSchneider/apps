// What this device knows of Skatteverket's tax data, for the screens of the
// Salaries: the answers the Household was made with, and whether the last
// request failed.
import { useChanges } from "platform/ui/hooks.ts";
import type { Household } from "../../../calc/plans/index.ts";
import { plainOf } from "../../../model/useHousehold.ts";
import { taxTables } from "../../../tax/device.ts";
import type { TaxDevice } from "./tax.ts";

/** Renders again when answers come, and when Skatteverket can or can't be reached. */
export function useTaxDevice(h: Household): TaxDevice {
  const tables = useChanges(taxTables);
  return { answers: plainOf(h).given.tax, failed: tables.failed };
}

/** Asks Skatteverket again for what is still missing. */
export function retryTax(): Promise<void> {
  return taxTables.retry();
}
