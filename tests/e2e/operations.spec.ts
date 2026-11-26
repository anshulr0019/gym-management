import { expect, test, type Page } from "@playwright/test";
import { receptionPath } from "../../lib/operations/check-in";
import { gymDate } from "../../lib/operations/shared";

const origin = "http://127.0.0.1:3111";
const config = { headers: { Origin: origin } };

function relativeDay(offset: number) {
  const date = new Date(gymDate());
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
async function enterOtp(page: Page, email: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Digit 1", { exact: true }).fill("654321");
  await page.getByRole("button", { name: "Verify code" }).click();
}
async function signIn(page: Page, email = "owner@kd.example") {
  await page.goto("/sign-in");
  await enterOtp(page, email);
  await expect(page).toHaveURL(/\/app$/);
}
async function action(page: Page, name: string, payload: object) {
  const response = await page.request.post("/api/operations", { ...config, data: { action: name, payload, requestId: crypto.randomUUID() } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
async function selectPlan(page: Page, name: string) {
  await page.goto("/studio/payments?do=sell");
  return page.locator("details[open]").first().getByLabel("Plan", { exact: true }).locator("option").filter({ hasText: new RegExp(`^${name} ·`) }).first().getAttribute("value");
}

test.describe("studio operations on a 390px phone", () => {
  test.skip(!process.env.OPERATIONS_TEST_DATABASE, "Set OPERATIONS_TEST_DATABASE to an empty disposable PostgreSQL database.");
  test.beforeEach(async ({ page }, info) => signIn(page, info.title.startsWith("add a member") ? "desk@kd.example" : undefined));

  test("add a member, take a partial UPI payment, follow up, settle dues and share the PDF", async ({ page }) => {
    await page.goto("/studio");
    await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
    if (process.env.OPERATIONS_TEST_PDF_DIRECTORY) await page.screenshot({ path: `${process.env.OPERATIONS_TEST_PDF_DIRECTORY}/studio-mobile.png`, fullPage: true });
    await page.getByRole("button", { name: "Quick actions", exact: true }).click();
    await page.getByRole("dialog", { name: "Quick actions" }).getByRole("link", { name: "New member", exact: true }).click();
    await page.getByLabel("Full name", { exact: true }).fill("Rahul Reception");
    await page.getByLabel("Mobile number", { exact: true }).fill("9876510001");
    await page.getByRole("button", { name: "Add member", exact: true }).click();
    await page.getByRole("button", { name: "Sell a plan", exact: true }).click();
    const form = page.locator("details[open]").first();
    const planId = await form.getByLabel("Plan", { exact: true }).locator("option").filter({ hasText: /^Quarterly ·/ }).getAttribute("value");
    await form.getByLabel("Plan", { exact: true }).selectOption(planId!);
    await form.getByLabel("Received (₹)", { exact: true }).fill("2000");
    await form.getByLabel("Mode", { exact: true }).selectOption("upi");
    await form.getByLabel("UPI or bank reference").fill("KD-UI-UPI-0001");
    await form.getByLabel("Balance promised by").fill(relativeDay(-1));
    await form.getByRole("button", { name: "Start date, discount or family" }).click();
    await form.getByLabel("Discount (%)", { exact: true }).fill("10");
    await form.getByLabel("Discount or waiver reason").fill("Joining offer");
    await form.getByRole("button", { name: "Review sale" }).click();
    const review = page.getByRole("dialog", { name: "Review membership and payment" });
    await expect(review.getByText("₹4,050.00")).toBeVisible();
    await expect(review.getByText("₹2,050.00")).toBeVisible();
    await review.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(form.getByRole("button", { name: "Create share link" })).toBeVisible();
    await page.goto("/studio/followups");
    await page.getByRole("button", { name: "Generate today’s tasks" }).click();
    await expect(page.getByRole("heading", { name: "Rahul Reception" })).toBeVisible();
    await expect(page.getByRole("link", { name: "WhatsApp" }).first()).toHaveAttribute("href", /wa\.me\/919876510001\?/);
    await page.goto("/studio/dues");
    const due = page.locator("article").filter({ hasText: "Rahul Reception" });
    await due.getByText("Record payment or open receipt").click();
    await due.getByRole("button", { name: "Review payment" }).click();
    await page.getByRole("dialog", { name: "Confirm changes" }).getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("No outstanding balances.")).toBeVisible();
    await page.goto("/studio/payments");
    const invoice = page.locator("article").filter({ hasText: "Rahul Reception" }).first();
    await invoice.getByText("Receipt and balance").click();
    await invoice.getByRole("button", { name: "Create share link" }).click();
    const share = invoice.getByLabel("Receipt link, valid for 3 days");
    await expect(share).toBeVisible();
    const result = await page.request.get(await share.inputValue());
    expect(result.ok()).toBe(true);
    expect(result.headers()["content-type"]).toBe("application/pdf");
    const output = process.env.OPERATIONS_TEST_PDF_DIRECTORY;
    if (output) {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(`${output}/receipt-a4.pdf`, await result.body());
      const thermal = await page.request.get(`${await share.inputValue()}&size=thermal`);
      expect(thermal.ok()).toBe(true);
      await writeFile(`${output}/receipt-thermal.pdf`, await thermal.body());
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test("an expired member creates a front-desk alert without recording attendance", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const planId = await selectPlan(page, "Past Plan");
    const member = await action(page, "member.save", { full_name: "Expired Reception", phone: "9876510002" });
    await action(page, "membership.sell", { member_id: member.id, plan_id: planId, start_on: relativeDay(-50), promised_by: relativeDay(-20) });
    await page.goto("/studio/reception");
    await expect(page.getByRole("img", { name: "Scan this code with your phone to check in" })).toBeVisible();
    if (process.env.OPERATIONS_TEST_PDF_DIRECTORY) await page.screenshot({ path: `${process.env.OPERATIONS_TEST_PDF_DIRECTORY}/reception-laptop.png`, fullPage: true });
    await page.getByLabel("Find a member").fill("0002");
    await page.getByRole("button", { name: /Expired Reception.*Check in/ }).click();
    await expect(page.locator(".reception-result")).toHaveClass(/result-blocked/);
    await expect(page.getByRole("region", { name: "Front-desk alerts" }).getByText("Expired Reception")).toBeVisible();
    const log = await page.request.get(`/api/operations?section=attendance&filters=${encodeURIComponent(JSON.stringify({ id: member.id }))}`);
    expect(await log.json()).toEqual([]);
  });

  test("freezing extends the current membership by seven days", async ({ page }) => {
    const planId = await selectPlan(page, "Half-yearly");
    const member = await action(page, "member.save", { full_name: "Freeze Reception", phone: "9876510003" });
    const sale = await action(page, "membership.sell", { member_id: member.id, plan_id: planId, promised_by: relativeDay(2) });
    const current = await page.request.get(`/api/operations?section=members&filters=${encodeURIComponent(JSON.stringify({ q: "9876510003" }))}`);
    const [before] = await current.json();
    await page.goto(`/studio/members?id=${member.id}`);
    await page.getByText("Freeze membership", { exact: true }).click();
    await page.getByLabel("Return date").fill(relativeDay(7));
    await page.locator("details[open]").getByLabel("Reason", { exact: true }).fill("Out of station");
    await page.locator("details[open]").getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("region", { name: "Member details" }).getByText("Frozen", { exact: true })).toBeVisible();
    const refreshed = await page.request.get(`/api/operations?section=members&filters=${encodeURIComponent(JSON.stringify({ q: "9876510003" }))}`);
    const [after] = await refreshed.json();
    expect(after.membership_id).toBe(sale.membership_id);
    expect(Date.parse(after.end_on) - Date.parse(before.end_on)).toBe(7 * 86400000);
  });

  test("cash mismatch requires an explanation", async ({ page }) => {
    await page.goto("/studio/cash");
    await expect(page.getByLabel("Reason", { exact: true })).toHaveAttribute("required", "");
    const response = await page.request.post("/api/operations", { ...config, data: { action: "cash.close", requestId: crypto.randomUUID(), payload: { denominations: {} } } });
    expect(response.status()).toBe(409);
    expect((await response.json()).error).toContain("Explain the difference");
    await page.getByLabel("Reason", { exact: true }).fill("Owner took the recorded cash to the bank.");
    await page.getByRole("button", { name: "Review cash closing" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Cash closed" })).toBeVisible();
  });

  test("validate and import a CSV with 50 members", async ({ page }) => {
    await page.goto("/studio/import");
    const text = "full_name,phone\n" + Array.from({ length: 50 }, (_, n) => `Imported Member ${n + 1},98888${String(n).padStart(5, "0")}`).join("\n");
    await page.getByLabel("Roster file").setInputFiles({ name: "members.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    await page.getByRole("button", { name: "Validate rows" }).click();
    await expect(page.getByText("50 rows are ready. 0 rows need changes.")).toBeVisible();
    await page.getByRole("button", { name: "Import valid rows" }).click();
    await expect(page.getByText("Imported 50 members. 0 rows were skipped.")).toBeVisible();
    await page.goto("/studio/members?q=9888800049");
    await expect(page.getByText("Imported Member 50", { exact: true })).toBeVisible();
  });
  test("paper entry saves with keyboard and resumes without adding old money to collections", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/studio/register");
    const collectionBefore = (await (await page.request.get("/api/operations?section=today")).json()).collection;
    const grid = page.getByRole("table", { name: "Paper register entry" });
    const name = grid.getByLabel("Name, row 1", { exact: true });
    await name.fill("Paper Ledger Member");
    await name.press("Enter");
    await expect(grid.getByLabel("Phone, row 1")).toBeFocused();
    await grid.getByLabel("Phone, row 1").fill("9876510131");
    await grid.getByLabel("Plan, row 1").selectOption({ label: "Monthly" });
    const [year, month, day] = relativeDay(-2).split("-");
    await grid.getByLabel("Start date, row 1").fill(`${day}/${month}/${year.slice(-2)}`);
    await expect(grid.getByLabel("End date, row 1")).not.toHaveValue("");
    await grid.getByLabel("Paid ₹, row 1").fill("1200");
    await grid.getByLabel("Due ₹, row 1").fill("300");
    await grid.getByLabel("Payment mode, row 1").selectOption("cash");
    await grid.getByLabel("Notes, row 1").fill("Entered from page 4");
    await grid.getByLabel("Notes, row 1").press("Enter");
    const saved = page.getByRole("region", { name: "Saved register rows" });
    await expect(saved.getByText("Paper Ledger Member")).toBeVisible();
    expect((await (await page.request.get("/api/operations?section=today")).json()).collection).toEqual(collectionBefore);
    await expect(grid.getByLabel("Name, row 2", { exact: true })).toBeFocused();
    await page.reload();
    await expect(saved.getByRole("link", { name: /^OB-/ }).first()).toBeVisible();
    await grid.getByLabel("Phone, row 1").fill("9876510131");
    await grid.getByLabel("Name, row 1", { exact: true }).fill("Duplicate");
    await expect(grid.getByRole("alert")).toContainText("already in the member register");
    if (process.env.OPERATIONS_TEST_PDF_DIRECTORY) await page.screenshot({ path: `${process.env.OPERATIONS_TEST_PDF_DIRECTORY}/register-laptop.png`, fullPage: true });
    await saved.getByRole("link", { name: "Paper Ledger Member" }).click();
    await expect(page.getByRole("region", { name: "Member details" })).toBeVisible();
    await expect(page.getByRole("complementary").getByText("Member roster")).toBeVisible();
    await page.goto("/studio");
    const checklist = page.getByRole("region", { name: "Migration checklist" });
    await expect(checklist).toBeVisible();
    await checklist.getByRole("button", { name: "Dismiss" }).click();
    await expect(checklist).toBeHidden();
    await page.reload();
    await expect(checklist).toHaveCount(0);
  });

  test("a phone signs in and checks in through the laptop QR", async ({ page, browser }) => {
    const plan = await selectPlan(page, "Monthly");
    const member = await action(page, "member.save", { full_name: "Phone Check In", phone: "9876510132" });
    await action(page, "membership.sell", { member_id: member.id, plan_id: plan, settle_full: true, mode: "card" });
    const link = await action(page, "member.link_code", { id: member.id });
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: origin });
    try {
      const screen = await phone.newPage();
      await signIn(screen, "member@kd.example");
      expect((await action(screen, "self.link", { code: link.code })).linked).toBe(true);
      await screen.request.post("/api/auth", { ...config, data: { action: "signout" } });
      const issued = page.waitForResponse(response => response.url().endsWith("/api/operations")
        && response.request().method() === "POST" && response.request().postDataJSON()?.action === "reception.qr" && response.ok());
      await page.goto("/studio/reception");
      const qr = await (await issued).json();
      await screen.goto(receptionPath(qr.token));
      await expect(screen).toHaveURL(/\/sign-in\?reception=/);
      await enterOtp(screen, "member@kd.example");
      await expect(screen.getByText(/Welcome, Phone/)).toBeVisible();
      await expect(page.locator(".reception-result")).toHaveClass(/result-ok/);
      await screen.reload();
      await expect(screen.getByText("You already used that QR code.")).toBeVisible();
    } finally { await phone.close(); }
  });

  test("reception queues a manual click offline and preserves the arrival on reconnect", async ({ page, context }) => {
    const plan = await selectPlan(page, "Monthly");
    const member = await action(page, "member.save", { full_name: "Offline Check In", phone: "9876510133" });
    await action(page, "membership.sell", { member_id: member.id, plan_id: plan, promised_by: relativeDay(1) });
    await page.goto("/studio/reception");
    await page.getByLabel("Find a member").fill("0133");
    await expect(page.getByRole("button", { name: /Offline Check In.*Check in/ })).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText("QR paused while offline.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: /Offline Check In.*Check in/ }).click();
    await expect(page.getByText("1 manual entry queued")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText("1 manual entry queued")).toBeHidden();
    const log = await page.request.get(`/api/operations?section=attendance&filters=${encodeURIComponent(JSON.stringify({ id: member.id }))}`);
    const entries = await log.json();
    expect(entries).toHaveLength(1);
    expect(entries[0].source).toBe("manual");
  });

  test("GST fields and summary are available only after registration is enabled", async ({ page }) => {
    await page.goto("/studio/reports");
    await expect(page.getByRole("link", { name: "GST", exact: true })).toHaveCount(0);
    await page.goto("/studio/settings");
    await expect(page.getByLabel("GSTIN", { exact: true })).toHaveCount(0);
    await page.getByLabel("We are GST registered").check();
    await page.getByLabel("Registered legal name").fill("KD Fitness Legal");
    await page.getByLabel("GSTIN", { exact: true }).fill("27AAAAA0000A1Z5");
    await page.getByLabel("Registered state").fill("Maharashtra");
    await page.getByLabel("SAC", { exact: true }).fill("999723");
    await page.getByLabel("GST rate (%)", { exact: true }).fill("5");
    await page.getByRole("button", { name: "Review", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.goto("/studio/reports");
    await expect(page.getByRole("link", { name: "GST", exact: true })).toBeVisible();
  });

});
