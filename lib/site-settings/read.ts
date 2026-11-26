import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { site } from "@/config/site";
import { publicClient } from "@/lib/supabase/server";
import { settingsSchema } from "@/lib/studio/schema";

export const currentSite = cache(async () => {
  await connection();
  const db = publicClient(60);
  if (!db) return site;
  const { data } = await db.from("site_settings").select("value").eq("key", "site").maybeSingle();
  const settings = settingsSchema.safeParse(data?.value);
  return settings.success ? { ...site, ...settings.data } : site;
});

export async function memberTransformations() {
  const db = publicClient(60);
  if (!db) return [];
  const { data } = await db.from("posts").select("id,caption,post_media(key,alt,role)").eq("visibility", "public").eq("featured", true).eq("status", "active").order("created_at", { ascending: false }).limit(6);
  return (data ?? []).flatMap((entry) => {
    const before = entry.post_media.find((photo) => photo.role === "before");
    const after = entry.post_media.find((photo) => photo.role === "after");
    return before && after ? [{ id: entry.id, caption: entry.caption, before, after }] : [];
  });
}
