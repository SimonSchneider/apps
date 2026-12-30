// The app with the new frontend. This becomes ../worker.js when it replaces the
// old one. The class has to keep its name, as the data belongs to it.
import "../build/wasm_exec.js";
import program from "../build/next.wasm";
import { AppObject, worker } from "../../../../cloudflare/app.js";

export default worker("WORKOUT");

export class Workout extends AppObject {
  static app = "workout";
  static program = program;
}
