import type { Metadata } from "next";
import { site } from "@/config/site";

export const publicRoutes = ["/", "/plans", "/leaderboard", "/trial", "/visit", "/privacy", "/terms", "/community-guidelines"] as const;
export function siteOrigin() {
  return process.env.SITE_URL ? new URL(process.env.SITE_URL).origin : null;
}

export function publicMetadata(title: string, path: string, description: string): Metadata {
  const origin = siteOrigin();
  return {
    title: title === site.name ? { absolute: title } : title, description,
    ...(origin ? { alternates: { canonical: `${origin}${path}` } } : {}),
    openGraph: { title: title === site.name ? title : `${title} | ${site.name}`, description, siteName: site.name, locale: "en_IN", type: "website",
      ...(origin ? { url: `${origin}${path}`, images: [{ url: `${origin}/og.png`, width: 1200, height: 630, alt: site.name }] } : {}) },
  };
}
