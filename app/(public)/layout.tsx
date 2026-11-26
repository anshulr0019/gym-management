import Link from "next/link";
import { currentSite } from "@/lib/site-settings/read";
import { PublicDock } from "@/components/navigation/public-dock";
import { PublicNav } from "@/components/navigation/public-nav";
import { Brand } from "@/components/ui/primitives";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const site = await currentSite();
  return <>
    <PublicNav />
    {!!site.announcement && <p className="announcement">{site.announcement}</p>}
    {children}
    <footer className="public-footer">
      <div className="frame footer-grid">
        <div><Link href="/"><Brand /></Link><p>{site.tagline}</p>{site.instagram && <a className="text-link" href={`https://www.instagram.com/${site.instagram.replace(/^@/, "")}/`}>Instagram</a>}</div>
        <nav aria-label="Gym links"><Link href="/plans">Plans</Link><Link href="/leaderboard">Leaderboard</Link><Link href="/visit">Visit</Link><Link href="/sign-in">Member sign-in</Link></nav>
        <nav aria-label="Gym policies"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/community-guidelines">Community guidelines</Link></nav>
      </div>
    </footer>
    <PublicDock number={site.whatsapp} />
  </>;
}
