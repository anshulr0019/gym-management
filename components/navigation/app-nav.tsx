"use client";

import Link from "next/link";
import { ChartNoAxesCombined, Dumbbell, House, Plus, UserRound, Utensils } from "lucide-react";
import { usePathname } from "next/navigation";

const tabs = [
  { label: "Today", href: "/app", Icon: House },
  { label: "Workouts", href: "/app/workouts", Icon: Dumbbell },
  { label: "Create", href: "/app/create", Icon: Plus },
  { label: "Nutrition", href: "/app/nutrition", Icon: Utensils },
  { label: "Progress", href: "/app/progress", Icon: ChartNoAxesCombined },
  { label: "Profile", href: "/app/settings", Icon: UserRound },
];

const subnavLinks = [
  { label: "Dashboard", href: "/app" },
  { label: "Workouts", href: "/app/workouts" },
  { label: "Nutrition", href: "/app/nutrition" },
  { label: "Progress", href: "/app/progress" },
  { label: "Leaderboard", href: "/app/leaderboard" },
  { label: "Stories", href: "/app/stories" },
  { label: "My plan", href: "/app/my-plan" },
  { label: "Profile", href: "/app/settings" },
];

export function AppNav() {
  const pathname = usePathname();
  return (
    <nav className="app-nav" aria-label="Member navigation">
      <div>
        {tabs.map(({ label, href, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : undefined}
            className={label === "Create" ? "app-create" : ""}
          >
            <Icon size={21} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function MemberSubnav() {
  const pathname = usePathname();
  return (
    <nav className="member-subnav" aria-label="Member sections">
      <div className="ops-chips">
        {subnavLinks.map(({ label, href }) => (
          <Link key={href} href={href} className="ops-chip" aria-current={pathname === href ? "page" : undefined}
            data-in-tabbar={tabs.some((tab) => tab.href === href) || undefined}>
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
