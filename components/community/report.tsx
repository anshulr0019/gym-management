"use client";

import { useState } from "react";
import { Flag } from "lucide-react";
import { BottomSheet, Toast } from "@/components/ui/controls";
import { Button } from "@/components/ui/primitives";
import { post } from "@/lib/client";

export function Report({ type, id, changeOpen }: { type: "lift" | "post" | "profile" | "story"; id: string; changeOpen?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  function toggle(next: boolean) { setOpen(next); changeOpen?.(next); }
  return <>
    <button type="button" className="text-link report-link" onClick={() => toggle(true)}><Flag size={15} aria-hidden="true" /> Report</button>
    <BottomSheet title={`Report ${type}`} open={open} close={() => toggle(false)}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        try {
          await post("/api/community", { action: "report", type, id, reason: data.get("reason"), details: data.get("details") });
          setMessage("Report sent to the gym owner.");
          setError(false);
        } catch (cause) {
          setMessage(cause instanceof Error ? cause.message : "Try again.");
          setError(true);
        } finally { setBusy(false); }
      }}>
        <label className="field">Reason<select name="reason"><option>Fake or misleading content</option><option>Wrong weight or bad form</option><option>Harassment or body-shaming</option><option>Nudity or inappropriate content</option><option>Posted without consent</option><option>Other</option></select></label>
        <label className="field">Details (optional)<textarea name="details" maxLength={400} /></label>
        <Button disabled={busy || (!!message && !error)}>Send report</Button>
      </form>
      <Toast message={message} error={error} />
    </BottomSheet>
  </>;
}
