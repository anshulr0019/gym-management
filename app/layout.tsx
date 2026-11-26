import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RegisterWorker } from "@/components/pwa";
import { site } from "@/config/site";
import "./globals.css";

const display = localFont({ src: "../node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-900-normal.woff2", variable: "--font-display", display: "swap", weight: "900" });
const body = localFont({ src: [
  { path: "../node_modules/@fontsource/manrope/files/manrope-latin-400-normal.woff2", weight: "400" },
  { path: "../node_modules/@fontsource/manrope/files/manrope-latin-700-normal.woff2", weight: "700" },
], variable: "--font-body", display: "swap" });

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0a0a0b" };
export const metadata: Metadata = {
  title: { default: site.name, template: `%s | ${site.name}` },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  description: "Train with purpose at KD Fitness Gym. Explore the gym, check the leaderboard and request a free trial.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-IN" className={`${display.variable} ${body.variable}`}><body>
    <a className="skip-link" href="#main-content">Skip to content</a>
    {children}
    <RegisterWorker />
  </body></html>;
}
