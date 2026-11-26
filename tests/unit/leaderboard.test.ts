import { describe, expect, it } from "vitest";
import { dots, epley, gymDay } from "@/lib/leaderboard/math";
import { submitLift } from "@/lib/leaderboard/schema";
import { trialInput } from "@/lib/site-settings/trial";
import { communityInput } from "@/lib/community/schema";
import { handleSchema } from "@/lib/auth/schemas";
import { maximumBytes, validatedSignature } from "@/lib/media/shared";

describe("strength calculations", () => {
  // Tim Konertz's coefficients as published by OpenPowerlifting.
  // https://gitlab.com/openpowerlifting/opl-data/-/blob/main/crates/coefficients/src/dots.rs
  it("matches DOTS examples and clamps at the formula's boundaries", () => {
    expect(dots(600, 83, "men")).toBeCloseTo(405.052425, 5);
    expect(dots(400, 63, "women")).toBeCloseTo(430.205983, 5);
    expect(dots(600, 250, "men")).toBe(dots(600, 210, "men"));
    expect(dots(400, 32, "women")).toBe(dots(400, 40, "women"));
    expect(dots(400, 80, "open")).toBeNull();
  });

  it("keeps singles exact and applies Epley only to multirep sets", () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(100, 6)).toBe(120);
  });

  it("rolls the gym date forward on midnight in India", () => {
    expect(gymDay(new Date("2026-06-18T19:00:00Z"))).toBe("2026-06-19");
  });
});

const uuid = "12345678-1111-4444-8888-123456789abc";
const lift = { action: "lift", type: uuid, weight: 100.5, reps: 1, mass: 74.9, date: gymDay(), video: uuid, poster: uuid, alt: "Bench press", note: "" };

describe("input boundaries", () => {
  it("requires half-kilo increments and proof", () => {
    expect(submitLift.safeParse(lift).success).toBe(true);
    expect(submitLift.safeParse({ ...lift, weight: 100.3 }).success).toBe(false);
    expect(submitLift.safeParse({ ...lift, video: undefined }).success).toBe(false);
    expect(submitLift.safeParse({ ...lift, date: "2000-01-01" }).success).toBe(false);
  });

  it("requires two dated progress photos and consent to feature publicly", () => {
    const photo = { id: uuid, width: 500, height: 750, alt: "Training progress", date: gymDay() };
    const post = { action: "post", kind: "progress", visibility: "public", consent: true, caption: "", photos: [photo, photo] };
    expect(communityInput.safeParse(post).success).toBe(true);
    expect(communityInput.safeParse({ ...post, consent: false }).success).toBe(false);
    expect(communityInput.safeParse({ ...post, photos: [photo] }).success).toBe(false);
  });

  it("normalizes phone numbers and handles", () => {
    const trial = { name: "Test Member", phone: "9876543210", day: gymDay(), time: "17:30", goal: "Improve technique", source: "Instagram" };
    expect(trialInput.parse(trial).phone).toBe("919876543210");
    expect(handleSchema.parse(" GYM_member ")).toBe("gym_member");
    expect(handleSchema.safeParse("bad input").success).toBe(false);
  });

  it("rejects mismatched media signatures and enforces each purpose's size", () => {
    expect(validatedSignature("image/webp", new TextEncoder().encode("RIFF0000WEBP"))).toBe(true);
    expect(validatedSignature("image/webp", new TextEncoder().encode("<svg>"))).toBe(false);
    expect(maximumBytes("lift_video")).toBe(25_000_000);
    expect(maximumBytes("story_video")).toBe(15_000_000);
  });
});
