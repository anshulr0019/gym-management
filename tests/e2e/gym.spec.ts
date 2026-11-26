import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  const first = page.getByLabel("Digit 1", { exact: true });
  await first.fill("654321");
  await expect(page.getByLabel("Digit 6")).toHaveValue("1");
  await page.getByRole("button", { name: "Verify code" }).click();
}

test("public routes are usable at 375 px and private routes require a session", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "KD Fitness Gym" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("dialog", { name: "Main menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Main menu" })).toBeHidden();
  for (const path of ["/app", "/studio", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
  }
  const response = await page.request.post("/api/studio", { headers: { Origin: "http://127.0.0.1:3111" }, data: { action: "join-regenerate", days: 1 } });
  expect(response.status()).toBe(403);
});

test("Google PKCE callback establishes a session and keeps Studio staff-only", async ({ page }) => {
  await page.goto("/auth/callback?code=invalid");
  await expect(page.getByText("Google sign-in didn’t finish. Try again.")).toBeVisible();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("link", { name: "Studio", exact: true })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/app$/);
});

test("member can sync a finished workout to a second device and keep it private", async ({ page, browser }) => {
  await signIn(page, "member@kd.example");
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("button", { name: /Open Quick Log/ }).click();
  await page.getByRole("dialog", { name: "Quick Log" }).getByRole("textbox").first().fill("Barbell Bench Press - Medium Grip 60kg x 8");
  await page.getByRole("button", { name: "Save to workout" }).click();
  await page.goto("/app/workouts");
  await page.getByRole("button", { name: "Resume workout" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.goto("/app/nutrition");
  await page.getByRole("button", { name: "Log food", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search foods" }).fill("banana");
  await page.getByRole("dialog").getByRole("button", { name: /Banana/i }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Log food", exact: true }).click();
  await expect(page.getByText(/Added to breakfast|Added to lunch|Added to dinner|Added to snacks/)).toBeVisible();
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Sync journal" }).click();
  await expect(page.getByText("Training journal synced.")).toBeVisible();
  const synced = await (await page.request.get("/api/training-sync")).json();
  expect(synced.snapshot.workouts[0].exercises[0].sets[0].weight).toBe(60);
  expect(synced.snapshot.foodLogs[0].food.name).toMatch(/banana/i);
  const stale = await page.request.post("/api/training-sync", {
    headers: { Origin: "http://127.0.0.1:3111" },
    data: { accountId: synced.accountId, version: synced.version - 1, snapshot: synced.snapshot },
  });
  expect(stale.status()).toBe(409);

  const second = await browser.newContext({ baseURL: "http://127.0.0.1:3111" });
  try {
    const device = await second.newPage();
    expect((await device.request.get("/api/training-sync")).status()).toBe(403);
    await signIn(device, "owner@kd.example");
    await expect(device.getByRole("link", { name: "Studio", exact: true })).toBeVisible();
    expect((await (await device.request.get("/api/training-sync")).json()).snapshot).toBeNull();
    const foreign = await device.request.post("/api/training-sync", {
      headers: { Origin: "http://127.0.0.1:3111" },
      data: { accountId: synced.accountId, version: synced.version, snapshot: synced.snapshot },
    });
    expect(foreign.status()).toBe(403);
    await second.clearCookies();
    await signIn(device, "member@kd.example");
    await expect(device).toHaveURL(/\/app$/);
    await device.goto("/app/settings");
    await device.getByRole("button", { name: "Sync journal" }).click();
    await expect(device.getByText("Training journal synced.")).toBeVisible();
    await device.goto("/app/progress");
    await expect(device.getByText(/bench press/i).first()).toBeVisible();
    await device.goto("/app/nutrition");
    await expect(device.getByText(/banana/i).first()).toBeVisible();
  } finally {
    await second.close();
  }
});

test("OTP sign-in, onboard with the join code and reject direct owner actions", async ({ page }) => {
  await signIn(page, "newmember@kd.example");
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Display name").fill("New Member");
  await page.getByLabel("Handle", { exact: true }).fill("trial_lifter");
  await expect(page.getByText("Handle available.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Division").selectOption("men");
  await page.getByLabel("Bodyweight (kg)").fill("75");
  await page.getByRole("checkbox", { name: "I confirm I am 18 or older." }).check();
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByLabel("Gym join code").fill("KDTEST1");
  await page.getByRole("button", { name: "Join the gym" }).click();
  await expect(page).toHaveURL(/\/app$/);
  const response = await page.request.post("/api/studio", {
    headers: { Origin: "http://127.0.0.1:3111" }, data: { action: "join-regenerate", days: 1 },
  });
  expect(response.status()).toBe(403);
});

test("lift proof goes from unverified to verified to removed with a notice", async ({ page, browser }) => {
  await signIn(page, "member@kd.example");
  await expect(page).toHaveURL(/\/app$/);
  await page.route("**/api/media/upload", async (route) => {
    const input = route.request().postDataJSON();
    const id = input.purpose === "lift_video" ? "65a618ac-ff59-4cb5-bbf0-c1c63af587f3" : "b7babda8-3a50-495b-8204-880ef560ccd7";
    await route.fulfill({ json: input.action === "presign" ? { id, url: `http://127.0.0.1:3111/mock-r2/${id}` } : { id: input.id } });
  });
  await page.route("**/mock-r2/**", async (route) => {
    expect(route.request().method()).toBe("PUT");
    expect(route.request().headers()["if-none-match"]).toBe("*");
    await route.fulfill({ status: 200, body: "" });
  });
  await page.goto("/app/create?mode=lift");
  await page.getByLabel("Weight (kg)", { exact: true }).fill("170.5");
  await page.getByLabel("Proof video").setInputFiles(resolve("tests/e2e/fixtures/lift.webm"));
  await page.getByRole("button", { name: "Log lift", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lift logged." })).toBeVisible();
  await page.getByRole("link", { name: "View leaderboard" }).click();
  await expect(page.getByText("Awaiting verification", { exact: true })).toBeVisible();

  const owner = await browser.newContext({ baseURL: "http://127.0.0.1:3111", viewport: { width: 390, height: 844 } });
  try {
    const studio = await owner.newPage();
    await signIn(studio, "owner@kd.example");
    await expect(studio).toHaveURL(/\/app$/);
    await studio.goto("/studio/moderation");
    await studio.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(studio.getByText("verified", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("170.5 kg", { exact: true })).toBeVisible();
    await expect(page.getByText("Verified", { exact: true })).toBeVisible();
    await studio.getByRole("button", { name: "Remove", exact: true }).click();
    await studio.getByRole("button", { name: "Remove lift", exact: true }).click();
    await expect(studio.getByText("removed", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("170.5 kg", { exact: true })).toHaveCount(0);
    await page.goto("/app/notifications");
    await expect(page.getByText("Your lift was removed")).toBeVisible();
    await expect(page.getByText("Fake or edited video", { exact: true })).toBeVisible();
  } finally { await owner.close(); }
});

test("a new quote story is visible and expires after 24 hours", async ({ page }) => {
  await signIn(page, "member@kd.example");
  await expect(page).toHaveURL(/\/app$/);
  await page.clock.install();
  await page.goto("/app/create?mode=story");
  await page.getByLabel("Quote", { exact: true }).fill("Tomorrow starts with one more rep.");
  await page.getByRole("button", { name: "Post story" }).click();
  await expect(page).toHaveURL(/\/app\/stories$/);
  await page.getByRole("button", { name: "Your stories" }).click();
  await expect(page.getByText("Tomorrow starts with one more rep.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close story viewer" }).click();
  await page.clock.fastForward(86_405_000);
  await expect(page.getByRole("button", { name: "Your stories" })).toHaveCount(0);
});
