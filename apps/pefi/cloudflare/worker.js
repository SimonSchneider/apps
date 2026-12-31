import "./build/wasm_exec.js";
import program from "./build/pefi.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("PEFI");

export class Pefi extends AppObject {
  static app = "pefi";
  static program = program;
}
