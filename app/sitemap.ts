import type { MetadataRoute } from "next";
import { publicRoutes, siteOrigin } from "@/lib/site-settings/seo";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return origin ? publicRoutes.map((path) => ({ url: `${origin}${path}`, changeFrequency: path === "/leaderboard" ? "daily" : "weekly" })) : [];
}
