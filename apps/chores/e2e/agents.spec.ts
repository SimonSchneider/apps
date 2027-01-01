import { expect, test } from "@playwright/test";
import { connect } from "platform/e2e/agents.ts";
import { add, group, newList, signIn, synced, tick, unique } from "./helpers.ts";

test("an assistant ticks off and adds chores, and can be removed", async ({ browser }) => {
  const name = unique("Anna");
  const phone = await signIn(browser, name);
  const path = await newList(phone, "Home");
  await add(phone, "Bins");
  await synced(phone);

  const other = await phone.context().newPage();
  const use = await connect(other, `Claude wants to use Chores as ${name}`);
  const { lists, chores } = await use("list_chores");
  expect([lists.length, chores.length, chores[0].name]).toEqual([1, 1, "Bins"]);
  await phone.goto(path);
  await expect(group(phone, "Today").getByText("Bins")).toBeVisible();
  const today = chores[0].due; // it's new, so it's due at once
  // Without doing anything on the phone.
  await use("complete_chore", { chore: chores[0].id, day: today });
  await expect(group(phone, "This week").getByText("Bins")).toBeVisible();
  await use("set_chore", { list: lists[0].id, name: "Vacuum", days_between: 14, today });
  await expect(tick(phone, "Vacuum")).toBeVisible();
  expect(await use("delete_chore", { chore: "no-such-chore" })).toContain("no such chore");

  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI assistants" }).click();
  await phone.getByRole("button", { name: "Remove Claude" }).click();
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Remove Claude" })).toBeHidden();
  await expect(use("list_chores")).rejects.toThrow();
});
