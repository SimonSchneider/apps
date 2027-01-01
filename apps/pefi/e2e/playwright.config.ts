import { config } from "platform/e2e/config.ts";

const base = config();

// A test never reaches the internet: every host but this machine is unknown
// to the browser, as on a device that is offline. A test that needs the rate
// server or Skatteverket stands in for it with page.route.
const offline = ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--no-proxy-server"];

export default { ...base, use: { ...base.use, launchOptions: { args: offline } } };
