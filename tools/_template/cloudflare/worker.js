import "./build/wasm_exec.js";
import program from "./build/newapp.wasm";
import { AppObject, worker } from "../../../cloudflare/app.js";

export default worker("NEW_APP");

export class NewApp extends AppObject {
  static app = "newapp";
  static program = program;
}
