"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Brand, ButtonLink, IconButton } from "@/components/ui/primitives";

const links = [["Plans", "/plans"], ["Leaderboard", "/leaderboard"], ["Visit", "/visit"], ["Member sign-in", "/sign-in"]] as const;

export function PublicNav() {
  const dialog = useRef<HTMLDialogElement>(null);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const update = () => { if (header.current) header.current.dataset.compact = String(window.scrollY > 48); };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return <header className="public-header" ref={header}>
    <div className="frame nav-row">
      <Link href="/" aria-label="KD Fitness Gym home"><Brand /></Link>
      <nav className="desktop-nav" aria-label="Main navigation">{links.map(([label, href]) => <Link key={href} href={href}>{label}</Link>)}</nav>
      <div className="desktop-nav"><ButtonLink href="/trial">Book a free trial</ButtonLink></div>
      <IconButton label="Open menu" className="mobile-menu-button" onClick={() => dialog.current?.showModal()}><Menu size={24} /></IconButton>
    </div>
    <dialog aria-label="Main menu" className="menu-dialog" ref={dialog}>
      <div className="frame menu-content">
        <div className="row between"><Brand /><IconButton label="Close menu" onClick={() => dialog.current?.close()}><X size={24} /></IconButton></div>
        <nav aria-label="Mobile navigation">{links.map(([label, href]) => <Link key={href} href={href} onClick={() => dialog.current?.close()}>{label}</Link>)}</nav>
        <ButtonLink href="/trial" className="menu-cta">Book a free trial</ButtonLink>
      </div>
    </dialog>
  </header>;
}
