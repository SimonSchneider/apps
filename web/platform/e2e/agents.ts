// An AI assistant for the browser tests: a program that connects and uses tools the way that Claude does.
import { createHash, randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

const redirect = "http://localhost:3118/callback";

/** Uses a tool. Returns its answer, or what the program reads if it can't. */
export type UseTool = (tool: string, args?: object) => Promise<any>;

export interface Program {
  /** Where it sends people to allow it. */
  path: string;
  /** Goes on from there, once the page is back in the program. */
  connected(): Promise<{ token: string; use: UseTool }>;
}

/** Registers a program, which then waits for someone to allow it on this page. */
export async function program(page: Page): Promise<Program> {
  const { client_id } = await (await page.request.post("/auth/agents/register", { data: { client_name: "Claude", redirect_uris: ["http://localhost/callback"] } })).json();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "a state" });
  await listen(page);
  return {
    path: `/connect?${query}`,
    async connected() {
      await expect(page.getByText("Back in the program")).toBeVisible();
      const code = new URL(page.url()).searchParams.get("code")!;
      const form = { grant_type: "authorization_code", code, client_id, redirect_uri: redirect, code_verifier: verifier };
      const { access_token: token } = await (await page.request.post("/auth/agents/token", { form })).json();
      const use: UseTool = async (name, args = {}) => {
        const res = await page.request.post("/mcp", { headers: { Authorization: `Bearer ${token}` }, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
        expect(res.status()).toBe(200);
        const { result } = await res.json();
        const { text } = result.content[0];
        return result.isError ? text : JSON.parse(text);
      };
      return { token, use };
    },
  };
}

/** Answers on a page what a program on the computer would. */
export const listen = (page: Page): Promise<unknown> => page.route(`${redirect}?*`, (route) => route.fulfill({ body: "Back in the program" }));

/** Has someone who is signed in on a page allow a program, in an app that's in English unless it says what the button says. */
export async function connect(page: Page, asks: string, allow = "Allow"): Promise<UseTool> {
  const claude = await program(page);
  await page.goto(claude.path);
  await expect(page.getByText(asks)).toBeVisible();
  await page.getByRole("button", { name: allow, exact: true }).click();
  return (await claude.connected()).use;
}
