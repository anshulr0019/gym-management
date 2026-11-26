import type { Metadata } from "next";
import Link from "next/link";
import { Bell } from "lucide-react";
import { requirePage } from "@/lib/auth/session";
import { AppNav, MemberSubnav } from "@/components/navigation/app-nav";
import { Brand } from "@/components/ui/primitives";
import { TrainingWorkspace } from "@/lib/training/workspace";
import { operationsActor } from "@/lib/operations/server";

export const metadata: Metadata = { title: "Member dashboard", robots: { index: false, follow: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { db, user, profile } = await requirePage("member");
  const [{ count }, staff] = await Promise.all([
    db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null),
    operationsActor(),
  ]);

  return (
    <TrainingWorkspace userId={user.id} trainingGoal={profile?.training_goal ?? ""}>
      <header className="member-header">
        <div className="row between">
          <Link href="/app">
            <Brand />
          </Link>
          <div className="row">
            {staff?.role && <Link href="/studio" className="text-link">Studio</Link>}
            <Link
              href="/app/notifications"
              className="notification-bell"
              aria-label={`Notifications${count ? `, ${count} unread` : ""}`}
            >
              <Bell size={23} />
              {!!count && <span>{count > 99 ? "99+" : count}</span>}
            </Link>
          </div>
        </div>
        <MemberSubnav />
      </header>
      <main id="main-content" className="member-frame">
        {children}
      </main>
      <AppNav />
    </TrainingWorkspace>
  );
}
