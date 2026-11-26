import { z } from "zod";
import { submitLift } from "@/lib/leaderboard/schema";

export const quoteBackgrounds = ["volt", "charcoal", "ember", "steel", "night", "chalk"] as const;
export const quoteFonts = ["display", "body", "serif"] as const;
export const emoji = ["🔥", "💪", "👏"] as const;
const alt = z.string().trim().min(1).max(140);
const postMedia = z.object({ id: z.uuid(), width: z.int().min(1).max(1600), height: z.int().min(1).max(1600), alt, date: z.iso.date().optional() });

export const communityInput = z.discriminatedUnion("action", [
  submitLift,
  z.object({ action: z.literal("replace-proof"), id: z.uuid(), video: z.uuid(), poster: z.uuid(), alt }),
  z.object({ action: z.literal("report"), type: z.enum(["lift", "post", "profile", "story"]), id: z.uuid(), reason: z.string().trim().min(1).max(90), details: z.string().trim().max(400) }),
  z.object({ action: z.literal("reaction"), type: z.enum(["lift", "post"]), id: z.uuid(), emoji: z.enum(emoji) }),
  z.object({ action: z.literal("post"), kind: z.enum(["physique", "progress"]), caption: z.string().trim().max(300),
    visibility: z.enum(["members", "public"]), consent: z.boolean(), photos: z.array(postMedia).min(1).max(4) })
    .refine((entry) => entry.kind !== "progress" || (entry.photos.length === 2 && entry.photos.every((photo) => photo.date)), "Choose a before and an after photo with their dates.")
    .refine((entry) => entry.visibility !== "public" || entry.consent, "Confirm permission before sharing a public post."),
  z.object({ action: z.literal("manage-post"), id: z.uuid(), change: z.enum(["hide", "unhide", "delete", "reactions-off", "reactions-on"]) }),
  z.object({ action: z.literal("comment"), id: z.uuid(), message: z.string().trim().min(1).max(220) }),
  z.object({ action: z.literal("story-quote"), quote: z.string().trim().min(1).max(240), background: z.enum(quoteBackgrounds), font: z.enum(quoteFonts), attribution: z.string().trim().max(60) }),
  z.object({ action: z.literal("story-photo"), photo: z.uuid(), alt }),
  z.object({ action: z.literal("story-video"), video: z.uuid(), poster: z.uuid(), alt }),
  z.object({ action: z.literal("story-view"), id: z.uuid() }),
  z.object({ action: z.literal("story-react"), id: z.uuid(), emoji: z.enum(["🔥", "💪"]) }),
  z.object({ action: z.literal("settings"), name: z.string().trim().min(2).max(48), bio: z.string().trim().max(150), goal: z.string().trim().max(120),
    mass: z.number().min(30).max(350), showMass: z.boolean(), alerts: z.boolean(), avatar: z.uuid().optional() }),
  z.object({ action: z.literal("notifications-read") }),
  z.object({ action: z.literal("delete-account"), confirm: z.literal("DELETE") }),
]);
