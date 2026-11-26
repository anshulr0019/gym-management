import { z } from "zod";

const id = z.uuid();
const note = z.string().trim().min(2).max(400);
const short = z.string().trim().min(2).max(48);
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const planOverride = z.object({ name: short, price: z.number().min(0).max(1_000_000).nullable(), caption: z.string().trim().min(1).max(180), popular: z.boolean().optional() });
export const settingsSchema = z.object({
  announcement: z.string().trim().max(160),
  hours: z.array(z.object({ days: z.array(z.int().min(0).max(6)).min(1).max(7),
    opens: clock, closes: clock }).refine((entry) => entry.closes > entry.opens, "Closing time must be after opening time.")).max(21),
  plans: z.array(planOverride).min(1).max(12),
});
export const studioInput = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["lift-verify", "lift-restore", "approve", "deny", "report-dismiss", "report-resolve", "month-reset", "story-pin", "post-feature", "post-unfeature"]), id }),
  z.object({ action: z.enum(["lift-proof", "ban", "unban", "story-remove", "post-remove"]), id, reason: note }),
  z.object({ action: z.literal("lift-remove"), id, category: z.enum(["fake", "weight", "form", "offsite", "duplicate", "other"]), reason: z.string().trim().max(400).optional() }).refine((value) => value.category !== "other" || (value.reason?.length ?? 0) >= 2, "Add a reason for removal."),
  z.object({ action: z.literal("lift-type-save"), id: id.optional(), name: short, slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/), active: z.boolean(), frozen: z.boolean() }),
  z.object({ action: z.literal("weight-save"), id: id.optional(), name: z.string().trim().min(1).max(30), min: z.number().min(0).max(999), max: z.number().min(1).max(1000) }).refine((entry) => entry.max > entry.min, "Choose a maximum above the minimum."),
  z.object({ action: z.literal("join-regenerate"), days: z.int().min(1).max(90) }),
  z.object({ action: z.literal("lead-status"), id, status: z.enum(["new", "contacted", "joined", "not_interested"]), notes: z.string().trim().max(400) }),
  z.object({ action: z.literal("site-save"), settings: settingsSchema }),
  z.object({ action: z.literal("announce"), reason: z.string().trim().min(2).max(160) }),
]);

export const removalReasons = {
  fake: "Fake or edited video",
  weight: "Wrong weight",
  form: "Bad form or depth",
  offsite: "Not performed at KD Fitness",
  duplicate: "Duplicate",
  other: "Other",
} as const;
