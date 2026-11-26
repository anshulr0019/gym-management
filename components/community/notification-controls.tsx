"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";

export function NotificationControls() {
  const [message, setMessage] = useState("");
  const router = useRouter();
  return <><Button variant="ghost" type="button" onClick={async () => {
    try { await post("/api/community", { action: "notifications-read" }); router.refresh(); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "Try again."); }
  }}>Mark all read</Button><Toast message={message} error /></>;
}
