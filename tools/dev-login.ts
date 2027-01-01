#!/usr/bin/env node
// Runs a login provider for local development and the browser tests, which lets
// anyone in under any name:
//
//   tools/dev-login.ts <app> [port]
import { Provider } from "../tests/server/provider.ts";

const [app = "", port = "9096"] = process.argv.slice(2);
const { url } = await Provider.start({ port: Number(port), id: app, secret: "dev-secret" });
console.log(`a login provider for ${app} is running on ${url}`);
