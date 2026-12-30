import "./build/wasm_exec.js";
import program from "./build/chores.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("CHORES");

export class Chores extends AppObject {
  static app = "chores";
  static program = program;
}
