import "./build/wasm_exec.js";
import program from "./build/parplan.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("PARPLAN");

export class Parplan extends AppObject {
  static app = "parplan";
  static program = program;
}
