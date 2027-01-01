import { expect, test } from "@playwright/test";
import { connect } from "platform/e2e/agents.ts";
import { logSet, signIn, start, synced, unique } from "./helpers.ts";

test("an assistant sees and adds workouts, and can be removed", async ({ browser }) => {
  const name = unique("Sam");
  const phone = await signIn(browser, name);
  await start(phone, "Squat");
  await logSet(phone, 60, 5);
  await phone.goto("/account");
  await synced(phone);

  const use = await connect(await phone.context().newPage(), `Claude wants to use Workout as ${name}`);
  const { workouts } = await use("list_workouts");
  expect(workouts).toMatchObject([{ going_on: true, exercises: [{ exercise: "Squat", sets: [{ weight_kg: 60, reps: 5 }] }] }]);
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  await use("log_workout", { started: ago(50), ended: ago(49), exercises: [{ exercise: "Deadlift", sets: [{ weight_kg: 100, reps: 5 }] }] });
  await phone.goto("/workouts");
  await expect(phone.getByText("Deadlift").first()).toBeVisible();

  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI assistants" }).click();
  await phone.getByRole("button", { name: "Remove Claude" }).click();
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Remove Claude" })).toBeHidden();
  await expect(use("list_workouts")).rejects.toThrow();
});
