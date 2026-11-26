import { describe, expect, it } from "vitest";
import { ClickToChatWhatsApp } from "../../lib/operations/channels";
import { day, gymDate, money, permitted, previousDay, sections, upiLink } from "../../lib/operations/shared";

describe("Studio contract", () => {
  it("displays Indian amounts and uses IST at midnight and across a leap day", () => {
    expect(money(10000000)).toBe("₹1,00,000.00");
    expect(gymDate(new Date("2026-03-31T18:29:59Z"))).toBe("2026-03-31");
    expect(gymDate(new Date("2026-03-31T18:30:00Z"))).toBe("2026-04-01");
    expect(previousDay("2024-03-01")).toBe("2024-02-29");
    expect(day("2024-02-29")).toBe("29 Feb 2024");
  });

  it("keeps operational navigation within each role's permissions", () => {
    expect(sections.every(section => permitted("owner", section))).toBe(true);
    expect(sections.filter(section => permitted("trainer", section))).toEqual(["members", "pt", "programs", "measurements"]);
    expect(permitted("manager", "reports")).toBe(true);
    expect(permitted("manager", "expenses")).toBe(false);
    expect(permitted("front_desk", "cash")).toBe(true);
    expect(permitted("front_desk", "settings")).toBe(false);
  });

  it("encodes invoice references in UPI and pre-fills WhatsApp without changing the message", () => {
    const upi = new URL(upiLink("gym@upi", "KD Fitness", 123456, "KD/26-27/0012"));
    expect(upi.searchParams.get("tn")).toBe("KD/26-27/0012");
    expect(upi.searchParams.get("am")).toBe("1234.56");
    const chat = new URL(new ClickToChatWhatsApp().link("98765 43210", "Hi, ₹1,234.56 is due."));
    expect(chat.pathname).toBe("/919876543210");
    expect(chat.searchParams.get("text")).toBe("Hi, ₹1,234.56 is due.");
  });
});

describe("Paper register date and amount input", () => {
  it("accepts day-first shorthand and rejects invalid calendar dates", async () => {
    const { registerDate, registerEnd } = await import("../../lib/operations/register");
    expect(registerDate("12/3", "2026-11-25")).toBe("2026-03-12");
    expect(registerDate("12/3/25", "2026-11-25")).toBe("2025-03-12");
    expect(registerDate("29/2/2025")).toBeNull();
    expect(registerEnd("2024-01-31", 1, "months")).toBe("2024-02-29");
    expect(registerEnd("2026-03-12", 1, "months")).toBe("2026-04-11");
    expect(registerEnd("2026-03-12", 7, "days")).toBe("2026-03-18");
  });

  it("preserves exact paise and rejects invalid input", async () => {
    const { registerPaise } = await import("../../lib/operations/register");
    expect(registerPaise("1500.01")).toBe(150001);
    expect(registerPaise("")).toBe(0);
    expect(registerPaise("0.009")).toBeNull();
    expect(registerPaise("-10")).toBeNull();
  });
});
