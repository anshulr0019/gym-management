import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-settings/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return { rules: { userAgent: "*", allow: "/", disallow: ["/app", "/studio", "/api", "/auth", "/onboarding", "/suspended", "/sign-in"] },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}) };
}
