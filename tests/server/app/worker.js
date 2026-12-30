import "./build/wasm_exec.js";
import program from "./build/test.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("TEST");

export class Test extends AppObject {
  static app = "test";
  static program = program;
}
