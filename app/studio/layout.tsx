import Link from "next/link";
import { Brand } from "@/components/ui/primitives";
import { StudioNavigation } from "@/components/operations/navigation";
import { studioActor } from "@/lib/operations/server";

export const metadata = { title: "KD Fitness Studio", robots: { index: false, follow: false } };

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { role } = await studioActor();
  return <><header className="member-header row between ops-header">
    <div className="row"><Link href="/studio"><Brand /></Link><span className="ops-header-section">Studio</span></div>
    <Link href="/app" className="text-link">Member app</Link>
  </header><StudioNavigation role={role}>{children}</StudioNavigation></>;
}
