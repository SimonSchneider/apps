import "../build/wasm_exec.js";
import program from "../build/before.wasm";
import { AppObject, worker } from "../../../../cloudflare/app.js";

export default worker("WORKOUT");

export class Workout extends AppObject {
  static app = "workout";
  static program = program;
}
