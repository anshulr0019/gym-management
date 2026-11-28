import { expect, test } from "@playwright/test";

const origin = process.env.KD_WORKER_ORIGIN;

test("production PWA serves an offline fallback and excludes private navigations from cache", async ({ page, context }) => {
  test.skip(!origin, "Set KD_WORKER_ORIGIN to a running OpenNext preview.");
  await context.addCookies([{ name: "kd_preview_probe", value: "1", url: origin! }]);
  await page.goto(origin!);
  await expect(page.getByRole("heading", { name: "KD Fitness Gym" })).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const protectedPage = await context.request.get(`${origin}/app`, { maxRedirects: 0 });
  expect(protectedPage.status()).toBe(307);
  expect(protectedPage.headers().location).toContain("/sign-in");
  const cached = await page.evaluate(async () => {
    await fetch("/data/exercises.json");
    const cache = await caches.open("kd-public-v3");
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cached).toContain("/offline.html");
  expect(cached).toContain("/data/exercises.json");
  expect(cached.every((path) => ["/offline.html", "/data/exercises.json"].includes(path) || path.startsWith("/_next/static/") || path.startsWith("/icons/"))).toBe(true);
  await context.setOffline(true);
  await page.goto(`${origin}/visit`);
  await expect(page.getByRole("heading", { name: "You’re offline." })).toBeVisible();
});
