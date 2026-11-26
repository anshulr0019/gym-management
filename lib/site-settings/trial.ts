import { z } from "zod";
import { gymDay } from "@/lib/leaderboard/math";

export const sources = ["Instagram", "Google Search / Maps", "Friend or member", "Walked past", "Other"] as const;
export const trialInput = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().max(23).transform((value) => value.replace(/[^0-9]/g, "")).transform((value) => value.length === 10 ? `91${value}` : value)
    .refine((value) => /^[1-9]\d{10,14}$/.test(value), "Enter a valid phone number with country code."),
  day: z.iso.date().refine((day) => day >= gymDay() && day <= gymDay(new Date(Date.now()+30*86_400_000)), "Choose a day in the next 30 days."),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  goal: z.string().trim().min(2).max(160),
  source: z.enum(sources),
  company: z.string().max(160).optional(),
});
