import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { serverClient } from "@/lib/supabase/server";

export type Profile = {
  id: string;
  handle: string;
  display_name: string;
  avatar_key: string | null;
  role: "user" | "member" | "owner";
  status: "active" | "banned";
  division: "men" | "women" | "open";
  bodyweight_kg: number;
  show_bodyweight: boolean;
  bio: string;
  training_goal: string;
  notifications_enabled: boolean;
  created_at: string;
};

export const session = cache(async () => {
  const db = await serverClient();
  if (!db) return null;
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data, error } = await db.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw new Error("The profile service is unavailable.");
  return { db, user, profile: data as Profile | null };
});

export async function requirePage(level: "user" | "member" | "owner") {
  const actor = await session();
  if (!actor) redirect("/sign-in");
  if (actor.profile?.status === "banned") redirect("/suspended");
  if (level === "owner" && actor.profile?.role !== "owner") redirect("/app");
  if (level === "member" && (!actor.profile || actor.profile.role === "user")) redirect("/onboarding");
  return actor;
}

export function canPost(profile: Profile | null | undefined) {
  return profile?.status === "active" && (profile.role === "member" || profile.role === "owner");
}
