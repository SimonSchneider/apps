import { config } from "platform/e2e/config.ts";

// Tests mustn't bother real stores.
export default config({ OFFERS: "off" });
