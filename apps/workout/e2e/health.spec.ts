import { expect, test, type Page } from "@playwright/test";
import { backup, importFile, logSet, start } from "./helpers.ts";

interface Asked {
  ask: string;
  id?: string;
  start?: number;
  end?: number;
  save?: boolean;
}

interface InHealth {
  id?: string;
  start: number;
  end: number;
  by: string;
}

/** What the stand-in for the app for iPhone keeps, across loading the page again. */
interface Phone {
  asked: Asked[];
  inHealth: InHealth[];
  watch: { state: string; heartRate?: number; since?: number };
}

/**
 * Stands in for the app for iPhone around the web app: does what that app does
 * with what it's asked, with its own idea of what's in Apple Health. With a
 * watch, that records when it's asked to, and saves its workout when it's told
 * to end.
 */
async function inTheApp(page: Page, { allowed = true, watch = false } = {}): Promise<void> {
  await page.addInitScript(
    ({ allowed, watch }) => {
      const read = (): Phone => JSON.parse(localStorage.getItem("phone") ?? '{"asked":[],"inHealth":[],"watch":{"state":"no"}}') as Phone;
      const health = {
        async postMessage(message: Asked) {
          const phone = read();
          phone.asked.push(message);
          const answer = ((): object => {
            switch (message.ask) {
              case "allow":
                return { allowed };
              case "list":
                return { workouts: phone.inHealth };
              case "save":
                phone.inHealth = [...phone.inHealth.filter((w) => w.id !== message.id), { id: message.id!, start: message.start!, end: message.end!, by: "phone" }];
                return {};
              case "delete":
                phone.inHealth = phone.inHealth.filter((w) => w.id !== message.id);
                return {};
              case "record":
                if (!watch) throw new Error("no Apple Watch");
                phone.watch = { state: "yes", heartRate: 112, since: Date.now() };
                return {};
              case "stop":
                // The watch starts a moment after the workout does. That's nothing in an hour, but much in a test's few seconds, so it's left out.
                if (message.save) phone.inHealth.push({ start: phone.watch.since! - 2000, end: Date.now(), by: "watch" });
                phone.watch = { state: "no" };
                return { stopped: true };
              case "recording":
                return phone.watch;
              default:
                throw new Error(`unknown: ${message.ask}`);
            }
          })();
          localStorage.setItem("phone", JSON.stringify(phone));
          return answer;
        },
      };
      Object.assign(window, { webkit: { messageHandlers: { health } } });
    },
    { allowed, watch },
  );
}

const phone = (page: Page): Promise<Phone> => page.evaluate(() => JSON.parse(localStorage.getItem("phone") ?? '{"asked":[],"inHealth":[],"watch":{"state":"no"}}') as Phone);
/** The ids of the workouts that the phone saved to Health, oldest first. */
const saved = async (page: Page): Promise<(string | undefined)[]> => (await phone(page)).inHealth.sort((a, b) => a.start - b.start).map((w) => w.id);

test("a browser has nothing about Apple Health", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByRole("region", { name: "Backup files" })).toBeVisible();
  await expect(page.getByText("Apple Health")).toBeHidden();
});

test("in the app for iPhone, finished workouts are saved to Apple Health from when it's turned on", async ({ page }) => {
  await inTheApp(page);
  await page.goto("/");
  await importFile(page, { app: "workout", version: 1, records: backup(2) });
  await expect(page.getByText("Imported 9 records")).toBeVisible();
  await page.goto("/account");
  const health = page.getByRole("region", { name: "Apple Health" });
  await health.getByRole("button", { name: "Save workouts to Apple Health" }).click();
  await expect(health).toContainText("Workouts you finish are saved to Apple Health as strength training, and recorded on Apple Watch if you have one. 0 are there now.");
  expect(await saved(page)).toEqual([]);

  // The one that's finished next, but not while it's going on.
  await start(page);
  await logSet(page, 80, 5);
  await page.waitForTimeout(1500);
  expect(await saved(page)).toEqual([]);
  await page.getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await saved(page)).length).toBe(1);
  const [workout] = (await phone(page)).inHealth;
  expect(workout!.end).toBeGreaterThan(workout!.start);

  // Without a watch the phone saves it, and says why the watch didn't, for whoever wonders.
  await page.getByRole("link", { name: "Account" }).click();
  await expect(health).toContainText("1 is there now. Last answer: Apple Watch: no Apple Watch.");

  // Earlier ones only if asked for. It's kept across loading the page again.
  await page.goto("/account");
  await health.getByRole("button", { name: "Save earlier workouts too" }).click();
  await expect(health).toContainText("3 are there now.");
  await expect(health.getByRole("button", { name: "Save earlier workouts too" })).toBeHidden();
  expect(await saved(page)).toEqual(["workout-0", "workout-1", workout!.id]);

  // A deleted one is deleted there too, until that's undone.
  await page.goto("/session/workout-0");
  await page.getByRole("button", { name: "Delete workout" }).click();
  await expect.poll(() => saved(page)).toEqual(["workout-1", workout!.id]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => saved(page)).toEqual(["workout-0", "workout-1", workout!.id]);

  await page.goto("/account");
  await health.getByRole("button", { name: "Stop saving to Apple Health" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Workouts are no longer saved to Apple Health." })).toBeVisible();
  await expect(health.getByRole("button", { name: "Save workouts to Apple Health" })).toBeVisible();
});

test("with an Apple Watch, a workout that starts here is recorded there, and Health gets the watch's", async ({ page }) => {
  await inTheApp(page, { watch: true });
  await page.goto("/account");
  const health = page.getByRole("region", { name: "Apple Health" });
  await health.getByRole("button", { name: "Save workouts to Apple Health" }).click();
  await expect(health).toContainText("0 are there now.");

  // The watch starts with the workout, and its heart rate shows next to the time, in a bar that's no higher for it.
  await start(page, "Squat");
  const bar = page.locator("header.bar");
  const height = (await bar.boundingBox())!.height;
  await expect(page.getByLabel("Heart rate 112")).toBeVisible();
  expect((await bar.boundingBox())!.height).toBe(height);
  expect((await phone(page)).asked.filter((m) => m.ask === "record")).toHaveLength(1);
  await logSet(page, 80, 5);

  // It ends with the workout. The phone saves nothing of its own next to what the watch has.
  await page.getByRole("button", { name: "Finish" }).click();
  await expect.poll(async () => (await phone(page)).inHealth.map((w) => w.by)).toEqual(["watch"]);
  expect((await phone(page)).asked.findLast((m) => m.ask === "stop")).toEqual({ ask: "stop", save: true });
  await page.goto("/account");
  await expect(health).toContainText("1 is there now.");
  await page.waitForTimeout(1500);
  expect((await phone(page)).inHealth.map((w) => w.by)).toEqual(["watch"]);
});

test("if Apple Health refuses, nothing is saved, and the app says where to allow it", async ({ page }) => {
  await inTheApp(page, { allowed: false });
  await page.goto("/account");
  const health = page.getByRole("region", { name: "Apple Health" });
  await health.getByRole("button", { name: "Save workouts to Apple Health" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Apple Health doesn’t let Workout save workouts." })).toBeVisible();
  await expect(health.getByRole("button", { name: "Save workouts to Apple Health" })).toBeVisible();
  expect((await phone(page)).asked).toEqual([{ ask: "allow" }]);
});
