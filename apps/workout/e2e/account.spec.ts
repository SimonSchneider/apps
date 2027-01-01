import { expect, test, type Page } from "@playwright/test";
import { deviceWithPasskeys, importFile, leavesAccount, logSet, reachesAccount, signIn, start, synced, unique, WIDE } from "./helpers.ts";
import { passkeysUrl, setupCode } from "platform/e2e/config.ts";
import { endSession, logIn } from "platform/e2e/helpers.ts";

test("workouts from before signing in go along, and to other devices", async ({ browser }) => {
  const name = unique("Kim");
  const phone = await (await browser.newContext()).newPage();
  await start(phone, "Squat");
  await logSet(phone, 80, 5);
  await phone.getByRole("button", { name: "Finish" }).click();
  await phone.getByRole("link", { name: "Back" }).click();
  await signIn(phone.context(), name);
  await synced(phone);
  const laptop = await signIn(browser, name);
  await expect(laptop.getByRole("button", { name: /^Today.*Squat.*80 × 5/ })).toBeVisible();

  // What's logged without a connection arrives later.
  await laptop.context().setOffline(true);
  await start(laptop);
  await logSet(laptop, 85, 5);
  await laptop.getByRole("button", { name: "Finish" }).click();
  await laptop.getByRole("link", { name: "Back" }).click();
  await expect(laptop.getByText(/changes waiting to sync/)).toBeVisible();
  await laptop.context().setOffline(false);
  const [, open] = phone.context().pages();
  await expect(open!.getByRole("button", { name: /^Today.*Squat.*85 × 5/ })).toBeVisible();
  await expect(laptop.getByText("Synced", { exact: true })).toBeVisible();
});

test("signing out takes everything off the device, but asks if some isn't on the server", async ({ browser }) => {
  const name = unique("Robin");
  const page = await signIn(browser, name);
  await start(page, "Squat");
  await logSet(page, 80, 5);
  await page.getByRole("button", { name: "Finish" }).click();
  await synced(page);
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByText("Everything is synced")).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "You’re signed out" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to sync" })).toBeVisible();
  await expect(page.getByText("Your workouts will show up here.")).toBeVisible();
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toEqual(["workout2-local"]);

  const again = await signIn(page.context(), name);
  await expect(again.getByRole("button", { name: /^Today.*Squat.*80 × 5/ })).toBeVisible();
  await again.context().setOffline(true);
  await start(again);
  await again.goto("/account");
  await again.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(again.getByRole("dialog")).toContainText("1 change on this device hasn’t reached the server yet, and will be lost.");
  await again.getByRole("button", { name: "Cancel" }).click();
  await again.goto("/workout");
  await logSet(again, 85, 5);
  await again.goto("/account");
  await again.getByRole("button", { name: "Sign out", exact: true }).click();
  const dialog = again.getByRole("dialog");
  await expect(dialog).toContainText("2 changes on this device haven’t reached the server yet, and will be lost.");
  // They can arrive while it asks, and then it says so.
  await again.context().setOffline(false);
  await again.evaluate(() => void dispatchEvent(new Event("online")));
  await expect(dialog).toContainText("Everything on this device has reached the server now.");
  await expect(dialog.getByRole("button", { name: "Sign out anyway" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(again.getByRole("status").filter({ hasText: "You’re signed out" })).toBeVisible();
});

test("a backup token downloads the log in the format of the files", async ({ browser, request }) => {
  const page = await signIn(browser, unique("Alex"));
  await start(page, "Squat");
  await logSet(page, 80, 5);
  await synced(page);
  await page.goto("/account");
  await page.getByRole("button", { name: "Create a backup token" }).click();
  const token = await page.getByRole("textbox", { name: "Backup token" }).inputValue();
  await expect(page.getByRole("button", { name: /^Copy/ })).toHaveText(["Copy token", "Copy address"]);
  const res = await request.get(await page.getByRole("textbox", { name: "Address for backups" }).inputValue(), { headers: { Authorization: `Bearer ${token}` } });
  const backup = await res.json();
  expect(backup).toMatchObject({ app: "workout", version: 1 });
  expect(backup.records).toContainEqual(expect.objectContaining({ type: "set", exerciseId: "ex-squat", weight: 80, reps: 5 }));

  // Someone else gets it as a file.
  const other = await (await browser.newContext()).newPage();
  await other.goto("/");
  await importFile(other, backup);
  await expect(other.getByRole("button", { name: "Resume workout" })).toBeVisible();

  await page.getByRole("button", { name: /^Remove the backup token/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("list", { name: "Backup tokens" })).toBeHidden();
});

test("an ended session is said on every screen, but not above the Log button", async ({ browser, page: stranger }) => {
  const name = unique("Kim");
  const page = await signIn(browser, name);
  const notice = await endSession(page);
  for (const path of ["/", "/overview", "/session", "/exercises", "/routines", "/account"]) {
    await page.goto(path);
    await expect(notice).toBeVisible();
  }
  // On the account's own screen it's the one way to sign in, as everywhere else.
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(1);
  // It says what the line on the home screen would.
  await page.goto("/");
  await expect(notice).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to sync" })).toBeHidden();

  // The Log button is where it is without it.
  await start(stranger, "Squat");
  await start(page, "Squat");
  const log = page.getByRole("button", { name: /^Log / });
  await expect(log).toBeVisible();
  await expect(notice).toBeHidden();
  expect(await log.boundingBox()).toEqual(await stranger.getByRole("button", { name: /^Log / }).boundingBox());
  await log.click();
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(notice).toBeVisible();

  await notice.getByRole("link", { name: "Sign in" }).click();
  await logIn(page, name, { opensAgain: false });
  await page.goto("/");
  await expect(page.getByRole("status").getByText(/^Synced$|waiting to sync/)).toBeVisible();
  await expect(notice).toBeHidden();

  // Someone who never had an account isn't signed out.
  await stranger.goto("/");
  await expect(stranger.getByRole("link", { name: "Sign in to sync" })).toBeVisible();
  await expect(stranger.getByText("You’re signed out")).toBeHidden();
});

test("a question is called by its title, starts on Cancel, and gives the keyboard back", async ({ browser }) => {
  const page = await signIn(browser, unique("Kim"));
  await page.goto("/account");
  const others = page.getByRole("button", { name: "Sign out other devices" });
  const dialog = page.getByRole("dialog", { name: "Sign out all other devices?" });
  await others.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  // Enter right away does nothing that can't be undone.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(others).toBeFocused();
  await expect(page.getByText("All other devices are signed out")).toBeHidden();

  // The other sheets are called by their headings too.
  await start(page, "Squat");
  await logSet(page, 60, 6);
  const set = page.getByRole("button", { name: "Edit set 1: 60 × 6" });
  await set.click();
  const sheet = page.getByRole("dialog", { name: "Squat, set 1" });
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  await expect(set).toBeFocused();
});

test("every screen leads to the account, without one too", async ({ page }) => {
  await start(page, "Squat");
  await logSet(page, 80, 5);
  await reachesAccount(page, ["/workout", "/pick", "/routines"], { tabs: ["/", "/overview", "/session", "/exercises"] });
  await page.goto("/account");
  // As wide as the buttons under it, on a phone and in a wide window.
  const width = async (name: string) => (await page.getByRole("main").getByRole(name === "Sign in" ? "link" : "button", { name, exact: true }).boundingBox())!.width;
  expect(await width("Sign in")).toBe(await width("Export backup"));
  await page.goto("/workout");
  await page.getByRole("button", { name: "Finish" }).click();
  await reachesAccount(page, [new URL(page.url()).pathname]);
  await page.setViewportSize(WIDE.viewport);
  await reachesAccount(page, [], { tabs: ["/", "/session", "/exercises", "/routines"] });
  await page.goto("/account");
  expect(await width("Sign in")).toBe(await width("Export backup"));
});

test("every screen has a name and a heading, and an address that doesn't exist says so", async ({ page }) => {
  await start(page, "Squat");
  await expect(page).toHaveTitle("Workout");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await logSet(page, 80, 5);
  await page.getByRole("button", { name: "Finish" }).click();
  const past = new URL(page.url()).pathname;
  const names = { "/": "Workout", "/overview": "Overview · Workout", "/session": "Workouts · Workout", "/exercises": "Exercises · Workout", "/routines": "Routines · Workout", "/routines/new": "New routine · Workout", "/account": "Account · Workout" };
  for (const [path, name] of Object.entries(names)) {
    await page.goto(path);
    await expect(page).toHaveTitle(name);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await page.goto(past);
  await expect(page).toHaveTitle(/^Today.* · Workout$/);

  // A workout that's gone, or an address that never was, leads home and says why.
  await page.goto("/session/gone");
  await expect(page.getByRole("status").filter({ hasText: "That page doesn’t exist" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  // A workout that's over is no surprise.
  await page.goto("/workout");
  await expect(page.getByRole("button", { name: "Start workout" })).toBeVisible();
  await expect(page.getByText("That page doesn’t exist")).toBeHidden();
});

test("the account has what every app has, and deleting it ends on the start screen", async ({ browser }) => {
  const page = await signIn(browser, unique("Kim"));
  await leavesAccount(page, { saving: "“Export backup” under Account", today: new Date().toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }) }); // the browser's language
  await expect(page.getByRole("link", { name: "Sign in to sync" })).toBeVisible();
});

test.describe("with passkeys only", () => {
  // The first account can only be made once, so these run in order.
  test.describe.configure({ mode: "serial" });
  test.use({ baseURL: passkeysUrl });

  let anna: Page;

  test("the first account takes the setup code", async ({ browser }) => {
    anna = await deviceWithPasskeys(browser);
    await anna.goto("/signin");
    await anna.getByLabel("Setup code").fill("not the setup code");
    await anna.getByLabel("Your name").fill("Anna");
    await anna.getByRole("button", { name: "Create account" }).click();
    await expect(anna.getByRole("alert")).toBeVisible();
    await anna.getByLabel("Setup code").fill(setupCode);
    await anna.getByRole("button", { name: "Create account" }).click();
    await expect(anna.getByText("Synced", { exact: true })).toBeVisible();
  });

  test("everyone after that needs an invitation", async ({ browser }) => {
    const bert = await deviceWithPasskeys(browser);
    await bert.goto("/signin");
    await expect(bert.getByText("Ask someone who uses this server for an invitation")).toBeVisible();
    await expect(bert.getByLabel("Your name")).toBeHidden();

    await anna.getByRole("link", { name: "Account", exact: true }).click();
    await anna.getByRole("button", { name: "Create an invitation" }).click();
    const link = await anna.getByRole("textbox", { name: "Invitation link" }).inputValue();
    await anna.goto(link);
    await expect(anna.getByText("You’re signed in as Anna")).toBeVisible();

    await bert.goto(link);
    await expect(bert.getByText("Anna invited you")).toBeVisible();
    await bert.getByLabel("Your name").fill("Bert");
    await bert.getByRole("button", { name: "Create account" }).click();
    await expect(bert.getByText("Synced", { exact: true })).toBeVisible();
    await bert.getByRole("link", { name: "Account", exact: true }).click();
    await expect(bert.getByText("Bert", { exact: true })).toBeVisible();

    const late = await deviceWithPasskeys(browser);
    await late.goto(link);
    await expect(late.getByText("already used")).toBeVisible();
  });

  test("a link signs in another device, and a passkey can be removed", async ({ browser }) => {
    await anna.goto("/account/passkeys");
    const passkeys = anna.getByRole("list", { name: "Passkeys" }).getByRole("listitem");
    await expect(passkeys).toHaveCount(1);
    await anna.getByRole("button", { name: "Sign in on another device" }).click();
    const laptop = await deviceWithPasskeys(browser);
    await laptop.goto(await anna.getByRole("textbox", { name: "Passkey link" }).inputValue());
    await laptop.getByRole("button", { name: "Add passkey" }).click();
    await expect(laptop.getByText("Synced", { exact: true })).toBeVisible();

    await anna.reload();
    await expect(passkeys).toHaveCount(2);
    await passkeys.last().getByRole("button").click();
    await anna.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(passkeys).toHaveCount(1);
  });
});
