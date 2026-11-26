import { z } from "zod";
import { gymDay } from "./math";

export const submitLift = z.object({
  action: z.literal("lift"), type: z.uuid(),
  weight: z.number().min(.5).max(999).refine((value) => Number.isInteger(value * 2), "Use half-kilo increments."),
  reps: z.int().min(1).max(30),
  mass: z.number().min(30).max(350),
  date: z.iso.date().refine((value) => {
    const earliest = new Date(Date.now() - 30 * 86_400_000);
    return value <= gymDay() && value >= gymDay(earliest);
  }, "Use a date within the last 30 days."),
  video: z.uuid(), poster: z.uuid(),
  alt: z.string().trim().min(1).max(140),
  note: z.string().trim().max(300),
});
