"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function BoardRefresh({ url, keyValue }: { url?: string; keyValue?: string }) {
  const router = useRouter();
  useEffect(() => {
    function refresh() {
      if (document.visibilityState === "visible" && !Array.from(document.querySelectorAll("video")).some((video) => !video.paused)) router.refresh();
    }
    const timer = window.setInterval(refresh, 12000);
    const sync = new BroadcastChannel("kd-board");
    sync.addEventListener("message", refresh);
    document.addEventListener("visibilitychange", refresh);
    let active = true;
    let cleanup: (() => void) | undefined;
    if (url && keyValue) void import("@supabase/supabase-js").then(({ createClient }) => {
      if (!active) return;
      const client = createClient(url, keyValue, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const channel = client.channel("kd-public-board").on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "leaderboard_revision",
      }, refresh).subscribe();
      cleanup = () => { void client.removeChannel(channel); };
    });
    return () => { active = false; cleanup?.(); window.clearInterval(timer); sync.close(); document.removeEventListener("visibilitychange", refresh); };
  }, [router, keyValue, url]);
  return null;
}
