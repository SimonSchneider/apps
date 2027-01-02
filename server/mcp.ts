// Answers programs that speak the Model Context Protocol, which is how AI agents
// use tools. It has the part of the protocol that a server with only tools
// needs: single requests over HTTP, without sessions or streams.
//
// Since version 2026-07-28 every request says which version it speaks. Older
// clients say it once, in "initialize". Both work, as nothing is remembered
// between requests in either case.
import { Refusal } from "./errors.ts";
import { isObject, json, readText, type Body } from "./http.ts";

const MODERN = "2026-07-28";
/** Versions with "initialize", the latest first. */
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const VERSIONS = [MODERN, ...LEGACY];

const PARSE = -32700;
const INVALID_REQUEST = -32600;
const NO_METHOD = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL = -32603;
const HEADER_MISMATCH = -32020;
const VERSION = -32022;

const MAX_BODY = 1 << 20;

/** The part of JSON Schema that tools describe their arguments with. Arguments that don't fit are turned down. */
export interface Input {
  type: "object" | "array" | "string" | "number" | "integer" | "boolean";
  description?: string;
  properties?: Record<string, Input>;
  required?: string[];
  items?: Input;
  enum?: string[];
  pattern?: string;
  minimum?: number;
  /** Numbers have to be more than this. */
  exclusiveMinimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  maxLength?: number;
}

/** An error that the agent can do something about. */
export class Problem extends Error {}

/** What an agent can find out about a tool. */
export interface ToolInfo {
  name: string;
  title: string;
  description: string;
  input: Input;
  /** It changes nothing. Otherwise clients may ask the user first. */
  readOnly?: boolean;
  /** It can lose something that was there. */
  destructive?: boolean;
  /** Calling it again with the same arguments changes nothing more. */
  idempotent?: boolean;
  /** It asks other websites. */
  openWorld?: boolean;
}

export interface Info {
  name: string;
  title: string;
  instructions: string;
}

class Failure extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const failure = (status: number, id: unknown, { code, message, data }: Failure): Response => json({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined && { data }) } }, status);

/** Answers one message from a user's agent. call runs a tool, and returns something to answer as JSON. */
export async function answerAgent(request: Request, info: Info, tools: ToolInfo[], call: (name: string, args: Body) => Promise<unknown>): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  let message: unknown;
  try {
    message = JSON.parse(await readText(request, MAX_BODY));
  } catch (err) {
    if (err instanceof Refusal) return failure(413, null, new Failure(INVALID_REQUEST, "The message is too large"));
    return failure(400, null, new Failure(PARSE, "Send one JSON-RPC message"));
  }
  if (!isObject(message)) return failure(400, null, new Failure(INVALID_REQUEST, "Send one JSON-RPC message"));
  const { id, method } = message;
  if (message["jsonrpc"] !== "2.0" || typeof method !== "string" || !method) return failure(400, id, new Failure(INVALID_REQUEST, "This isn't a JSON-RPC request"));
  if (id === undefined || id === null) return new Response(null, { status: 202 }); // a notification, and none of them matter here

  const params = isObject(message["params"]) ? message["params"] : {};
  const meta = isObject(params["_meta"]) ? params["_meta"] : {};
  const version = meta["io.modelcontextprotocol/protocolVersion"];
  const modern = !!version || request.headers.get("MCP-Protocol-Version") === MODERN;
  const server = { name: info.name, title: info.title, version: "1.0" };
  try {
    if (modern) check(request.headers, version, method, params["name"]);
  } catch (err) {
    return failure(400, id, err as Failure);
  }
  try {
    const result = await answer();
    return json({ jsonrpc: "2.0", id, result: modern ? { ...result, resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": server } } : result });
  } catch (err) {
    if (err instanceof Failure) return failure(modern && err.code === NO_METHOD ? 404 : 200, id, err);
    console.error("tool failed", params["name"], err);
    return failure(200, id, new Failure(INTERNAL, "Something went wrong on the server"));
  }

  async function answer(): Promise<Body> {
    const capabilities = { tools: {} };
    const cache = modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {};
    if (method === "server/discover" && modern) return { supportedVersions: VERSIONS, capabilities, instructions: info.instructions, ...cache };
    if (method === "initialize" && !modern) {
      const asked = params["protocolVersion"] as string;
      return { protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities, serverInfo: server, instructions: info.instructions };
    }
    if (method === "ping" && !modern) return {};
    if (method === "tools/list") return { tools: tools.map(describe), ...cache };
    if (method !== "tools/call") throw new Failure(NO_METHOD, `Method not found: ${method}`);
    const tool = tools.find((t) => t.name === params["name"]);
    if (!tool) throw new Failure(INVALID_PARAMS, `Unknown tool: ${params["name"]}`);
    const args = params["arguments"] ?? {};
    try {
      const wrong = misfit(tool.input, args, "");
      if (wrong) throw new Problem(wrong);
      return { content: content(JSON.stringify(await call(tool.name, args as Body))) };
    } catch (err) {
      if (err instanceof Problem) return { content: content(err.message), isError: true };
      throw err;
    }
  }
}

const content = (text: string) => [{ type: "text", text }];

/** Compares what a request says about itself with its headers, which is what anything between the client and here goes by. */
function check(headers: Headers, version: unknown, method: string, name: unknown): void {
  const said: [string, unknown][] = [["MCP-Protocol-Version", version], ["Mcp-Method", method]];
  if (method === "tools/call") said.push(["Mcp-Name", name]);
  for (const [header, want] of said) {
    const got = decode(headers.get(header) ?? "");
    if (!got || got !== want) throw new Failure(HEADER_MISMATCH, `Header mismatch: ${header} is missing or differs from the body`);
  }
  if (version !== MODERN) throw new Failure(VERSION, "Unsupported protocol version", { supported: VERSIONS, requested: version });
}

/** Reads a header that may be in Base64, as names can have any letters. */
function decode(value: string): string {
  const inner = /^=\?base64\?(.*)\?=$/.exec(value)?.[1];
  return inner === undefined ? value : Buffer.from(inner, "base64").toString();
}

const describe = ({ name, title, description, input, readOnly = false, destructive = false, idempotent = readOnly, openWorld = false }: ToolInfo) => ({
  name,
  title,
  description,
  inputSchema: strict(input),
  annotations: { readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: openWorld },
});

/** Says that objects have nothing but what's described. */
function strict(input: Input): object {
  return {
    ...input,
    ...(input.items && { items: strict(input.items) }),
    ...(input.type === "object" && { properties: Object.fromEntries(Object.entries(input.properties ?? {}).map(([name, p]) => [name, strict(p)])), additionalProperties: false }),
  };
}

/** What's wrong with a value, in words for the agent, or nothing. */
function misfit(input: Input, value: unknown, path: string): string | undefined {
  const at = path || "The arguments";
  const is = {
    object: isObject(value),
    array: Array.isArray(value),
    string: typeof value === "string",
    number: Number.isFinite(value),
    integer: Number.isSafeInteger(value),
    boolean: typeof value === "boolean",
  }[input.type];
  if (!is) return `${at} must be of type ${input.type}`;
  if (isObject(value)) {
    const inner = (name: string) => (path ? `${path}.${name}` : name);
    const missing = input.required?.find((name) => !Object.hasOwn(value, name));
    if (missing) return `${inner(missing)} is missing`;
    for (const [name, v] of Object.entries(value)) {
      const known = Object.hasOwn(input.properties ?? {}, name) ? input.properties![name] : undefined;
      const wrong = known ? misfit(known, v, inner(name)) : `There's no argument called ${inner(name)}`;
      if (wrong) return wrong;
    }
  }
  if (Array.isArray(value)) {
    if (value.length > (input.maxItems ?? Infinity)) return `${at} can't have more than ${input.maxItems} items`;
    if (value.length < (input.minItems ?? 0)) return `${at} can't have less than ${input.minItems} items`;
    for (const [i, v] of value.entries()) {
      const wrong = input.items && misfit(input.items, v, `${path}[${i}]`);
      if (wrong) return wrong;
    }
  }
  if (typeof value === "string") {
    if (input.enum && !input.enum.includes(value)) return `${at} must be one of ${input.enum.join(", ")}`;
    if (input.pattern && !new RegExp(input.pattern, "u").test(value)) return `${at} must match ${input.pattern}`;
    if (value.length > (input.maxLength ?? Infinity)) return `${at} can't be longer than ${input.maxLength}`;
  }
  if (typeof value === "number") {
    if (value < (input.minimum ?? -Infinity)) return `${at} can't be less than ${input.minimum}`;
    if (value <= (input.exclusiveMinimum ?? -Infinity)) return `${at} must be more than ${input.exclusiveMinimum}`;
    if (value > (input.maximum ?? Infinity)) return `${at} can't be more than ${input.maximum}`;
  }
  return undefined;
}
