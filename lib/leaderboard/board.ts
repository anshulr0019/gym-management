import { z } from "zod";
import { publicClient } from "@/lib/supabase/server";
import type { session } from "@/lib/auth/session";

export const filterSchema = z.object({
  lift: z.string().regex(/^[a-z0-9-]{2,40}$/).catch("deadlift"),
  division: z.enum(["men", "women", "open"]).catch("men"),
  period: z.enum(["month", "year", "all"]).catch("all"),
  mode: z.enum(["absolute", "relative"]).catch("absolute"),
  weight: z.uuid().optional().catch(undefined),
  verified: z.enum(["yes", "no"]).catch("no"),
});
export type BoardRow = { rank: number; handle: string | null; display_name: string | null; weight_kg: number | null; points: number | null; verified: boolean; awaiting: boolean; lift_id: string | null; poster_key: string | null; video_key: string | null; bodyweight_kg: number | null };
export type LiftType = { id: string; slug: string; name: string; frozen: boolean; is_active: boolean };
export type WeightClass = { id: string; label: string; minimum: number; maximum: number };
const defaultTypes = [
  ["back-squat", "Back Squat"], ["bench-press", "Bench Press"], ["deadlift", "Deadlift"], ["overhead-press", "Overhead Press"], ["weighted-pull-up", "Weighted Pull-up"],
].map(([slug, name]) => ({ slug, name, id: slug, frozen: false, is_active: true }));

export async function board(filters: z.infer<typeof filterSchema>, actor?: NonNullable<Awaited<ReturnType<typeof session>>>) {
  const db = actor?.db ?? publicClient();
  const big = { id: "big-3", slug: "big-3", name: "Big 3 Total", frozen: false, is_active: true };
  if (!db) return { types: [...defaultTypes, big], weights: [] as WeightClass[], rows: [] as BoardRow[] };
  const [types, weights, rows] = await Promise.all([
    db.from("lift_types").select("id,slug,name,frozen,is_active").eq("is_active", true).order("sort"),
    db.from("weight_classes").select("*").order("minimum"),
    db.rpc("leaderboard", { lift_slug: filters.lift, group_name: filters.division, period: filters.period,
      ranking: actor && filters.division !== "open" ? filters.mode : "absolute", class_id: filters.weight ?? null, verified_only: !actor || filters.verified === "yes" }),
  ]);
  if (types.error || weights.error || rows.error) throw new Error("The leaderboard is temporarily unavailable.");
  return { types: [...(types.data as LiftType[]), big], weights: weights.data as WeightClass[], rows: rows.data as BoardRow[] };
}
