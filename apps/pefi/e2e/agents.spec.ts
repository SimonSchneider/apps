import { expect, test } from "@playwright/test";
import { connect } from "platform/e2e/agents.ts";
import { amount } from "../web/src/ui/format.ts";
import { openFile, signIn, synced, unique } from "./helpers.ts";

test("an assistant sees and records balances, and can be removed", async ({ browser }) => {
  const name = unique("Anna");
  const phone = await signIn(browser, name);
  await phone.goto("/");
  await openFile(phone);
  await synced(phone);

  const use = await connect(await phone.context().newPage(), `Claude wants to use Pefi as ${name}`);
  const { economies } = await use("list_economies");
  const today = new Date().toISOString().slice(0, 10);
  const economy = economies[0].id;
  const before = await use("get_overview", { economy, today });
  await phone.goto("/");
  const worth = phone.getByRole("region", { name: "Net worth", exact: true });
  const shown = async () => ((await worth.textContent()) ?? "").replace(/\s/g, " ");
  await expect.poll(shown).toContain(amount(before.net_worth.total).replace(/\s/g, " "));

  const checking = before.accounts.find((a: { name: string }) => a.name === "Checking");
  await use("record_balances", { economy, date: today, balances: [{ account: checking.id, amount: checking.balance + 7000 }] });
  // Without doing anything on the phone.
  await expect.poll(shown).toContain(amount(before.net_worth.total + 7000).replace(/\s/g, " "));

  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI assistants" }).click();
  await phone.getByRole("button", { name: "Remove Claude" }).click();
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Remove Claude" })).toBeHidden();
  await expect(use("list_economies")).rejects.toThrow();
});
