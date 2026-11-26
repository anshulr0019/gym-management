"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, CircleDollarSign, Ellipsis, Plus, Search, Users } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BottomSheet } from "@/components/ui/controls";
import { label, permitted, sections, ui, type Role } from "@/lib/operations/shared";

export function StudioNavigation({ role, children }: { role: Role; children: ReactNode }) {
  const [sheet, setSheet] = useState<"quick" | "more" | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const search = useRef<HTMLInputElement>(null);
  const navigation = sections.filter(section => permitted(role, section)).map(section => ({
    href: section === "today" ? "/studio" : `/studio/${section}`, name: ui.title[section],
  }));
  const shortcuts = [
    ["New member", "/studio/members?do=new"], ["Take payment", "/studio/payments?do=collect"],
    ["Renew membership", "/studio/payments?do=renew"], ["Check-in", "/studio/reception"],
    ["New enquiry", "/studio/leads?do=new"], ...(role === "owner" ? [["Add expense", "/studio/expenses?do=new"]] : []),
  ];
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || (event.target instanceof HTMLElement &&
          (event.target.matches("input, textarea, select") || event.target.isContentEditable))) return;
      if (event.key === "/" && pathname !== "/studio/reception") { event.preventDefault(); search.current?.focus(); }
      if (role !== "trainer" && event.key.toLowerCase() === "n") { event.preventDefault(); router.push("/studio/members?do=new"); }
      if (role !== "trainer" && event.key.toLowerCase() === "r") { event.preventDefault(); router.push("/studio/reception"); }
      if (role !== "trainer" && event.key.toLowerCase() === "p") { event.preventDefault(); router.push("/studio/payments?do=collect"); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [pathname, role, router]);

  if (pathname === "/studio/reception") return <main id="main-content" className="desk-main">{children}</main>;

  const links = <>
    {navigation.map(({ href, name }) => <Link key={href} href={href} className="ops-nav-link" aria-current={pathname === href ? "page" : undefined}
      onClick={() => setSheet(null)}>{name}</Link>)}
    {role === "owner" && <><span className="ops-nav-group">Community</span>
      {[["Moderation", "moderation"], ["Community accounts", "community-members"], ["Leaderboard", "leaderboard"], ["Stories", "stories"],
        ["Site content", "site-content"], ["Join code", "join-code"]].map(([name, href]) => <Link className="ops-nav-link" key={href}
        href={`/studio/${href}`} onClick={() => setSheet(null)}>{name}</Link>)}</>}
  </>;
  return <div className="ops-shell">
    <aside className="ops-sidebar"><nav aria-label="Studio sections">
      <button type="button" className="button button--ghost ops-desktop-quick" onClick={() => setSheet("quick")}><Plus size={17}/>{ui.quick}</button>
      <p className="ops-nav-group">{label(role)}</p>{links}
    </nav></aside>
    <main id="main-content" className="ops-main">
      <form action="/studio/members" className="ops-global-search">
        <Search size={18} aria-hidden="true"/><input ref={search} name="q" placeholder={ui.search} aria-label="Search members"/>
        <button className="button button--ghost">{ui.searchAction}</button>
      </form>
      {children}
    </main>
    <nav className="ops-tabbar" aria-label="Studio navigation">
      <Link href={role === "trainer" ? "/studio/pt" : "/studio"} aria-current={pathname === "/studio" ? "page" : undefined}><CalendarDays size={21}/>{role === "trainer" ? "Schedule" : ui.today}</Link>
      <Link href="/studio/members" aria-current={pathname === "/studio/members" ? "page" : undefined}><Users size={21}/>{ui.members}</Link>
      <button type="button" aria-label={ui.quick} className="ops-quick" onClick={() => setSheet("quick")}><Plus size={23}/><span>Quick</span></button>
      <Link href={role === "trainer" ? "/studio/programs" : "/studio/payments"} aria-current={pathname === "/studio/payments" ? "page" : undefined}><CircleDollarSign size={21}/>{role === "trainer" ? "Plans" : "Payments"}</Link>
      <button type="button" onClick={() => setSheet("more")}><Ellipsis size={22}/>{ui.more}</button>
    </nav>
    <BottomSheet open={sheet === "quick"} close={() => setSheet(null)} title={ui.quick}>
      <div className="ops-sheet-links">{(role === "trainer" ? [["PT schedule", "/studio/pt"], ["Workout plans", "/studio/programs"], ["Measurements", "/studio/measurements"]] : shortcuts)
        .map(([text, href]) => <Link className="button button--ghost" key={href} href={href} onClick={() => setSheet(null)}>{text}</Link>)}</div>
    </BottomSheet>
    <BottomSheet open={sheet === "more"} close={() => setSheet(null)} title="Studio sections"><nav className="ops-sheet-nav" aria-label="More Studio sections">{links}</nav></BottomSheet>
  </div>;
}
