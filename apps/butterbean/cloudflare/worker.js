import "./build/wasm_exec.js";
import program from "./build/butterbean.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("BUTTERBEAN");

export class Butterbean extends AppObject {
  static app = "butterbean";
  static program = program;
}
