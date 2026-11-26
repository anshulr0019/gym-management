import { z } from "zod";

export const handleSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/, "Use 3–24 letters, numbers or underscores.");
export const profileFields = {
  handle: handleSchema,
  displayName: z.string().trim().min(2, "Enter a display name.").max(48),
  division: z.enum(["men", "women", "open"]),
  bodyweight: z.number().min(30).max(350),
  adult: z.literal(true, { error: "Confirm you are 18 or older." }),
};
const email = z.email().trim().toLowerCase().max(254);
const captcha = z.string().min(1).max(2048).optional();
export const authInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("google"), reception: z.string().max(100).optional() }),
  z.object({ action: z.literal("send"), email, captcha }),
  z.object({ action: z.literal("verify"), email, code: z.string().regex(/^\d{6}$/), reception: z.string().max(100).optional() }),
  z.object({ action: z.literal("signout") }),
  z.object({ action: z.literal("profile"), ...profileFields, avatar: z.uuid().optional() }),
  z.object({ action: z.literal("join"), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,16}$/, "Enter the current reception code.") }),
  z.object({ action: z.literal("request") }),
]);
