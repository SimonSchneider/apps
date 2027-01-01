import { TaxTables } from "./device.ts";

/** The tax tables that the web app reads. They ask again for what's missing when the device comes online. */
export const taxTables = new TaxTables();
addEventListener("online", () => void taxTables.retry());
