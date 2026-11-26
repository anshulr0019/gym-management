"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui/primitives";
import { BottomSheet, Toast } from "@/components/ui/controls";
import { removalReasons } from "@/lib/studio/schema";
import { post } from "@/lib/client";

export function useStudio() {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  async function submit(input: Record<string, unknown>) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await post("/api/studio", input);
      setNotice("Saved.");
      setError(false);
      const broadcast = new BroadcastChannel("kd-board");
      broadcast.postMessage("change");
      broadcast.close();
      router.refresh();
      return true;
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Try again.");
      setError(true);
      return false;
    } finally { inFlight.current = false; setBusy(false); }
  }
  return { submit, busy, notice, error };
}

export function StudioAction({ action, id, label, reason, danger = false }: { action: string; id?: string; label: string; reason?: boolean; danger?: boolean }) {
  const { submit, busy, notice, error } = useStudio();
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant={danger ? "danger" : "ghost"} disabled={busy} onClick={() => {
      if (reason) setOpen(true);
      else void submit({ action, id });
    }}>{label}</Button>
    {reason && <BottomSheet title={label} open={open} close={() => setOpen(false)}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const success = await submit({ action, id, reason: data.get("reason") });
        if (success) setOpen(false);
      }}>
        <label className="field">Reason<textarea required name="reason" minLength={2} maxLength={400} /></label>
        <Button variant={danger ? "danger" : "primary"} disabled={busy}>{label}</Button>
        <Toast message={error ? notice : ""} error />
      </form>
    </BottomSheet>}
    <Toast message={!open ? notice : ""} error={error} />
  </>;
}

type ReviewLift = { id: string; status: string; weight_kg: number; reps: number; performed_on: string; note: string; removed_reason: string | null; user_id: string; alt: string };
export function LiftReview({ lift, children }: { lift: ReviewLift; children: ReactNode }) {
  const { submit, busy, notice, error } = useStudio();
  const [remove, setRemove] = useState(false);
  const [category, setCategory] = useState<keyof typeof removalReasons>("fake");
  const start = useRef<{ x: number; y: number } | null>(null);
  return <Card className="stack moderation-card">
    <div className="row between" onTouchStart={(event) => { start.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
      onTouchEnd={(event) => {
        if (!start.current || lift.status === "removed") return;
        const x = event.changedTouches[0].clientX - start.current.x;
        const y = event.changedTouches[0].clientY - start.current.y;
        start.current = null;
        if (Math.abs(y) > 35) return;
        if (x < -80) setRemove(true);
        if (x > 80 && lift.status !== "verified") void submit({ action: "lift-verify", id: lift.id });
      }}>
      <h3>{lift.weight_kg} kg × {lift.reps}</h3><span className="muted">{lift.status.replace("_", " ")}</span>
    </div>
    <p className="muted">{lift.performed_on} {lift.note && `· ${lift.note}`}</p>
    {children}
    {lift.removed_reason && <p>{lift.removed_reason}</p>}
    <div className="form-actions">
      {lift.status === "removed" ? <Button type="button" disabled={busy} onClick={() => void submit({ action: "lift-restore", id: lift.id })}>Restore</Button> : <>
        {lift.status !== "verified" && <Button type="button" disabled={busy} onClick={() => void submit({ action: "lift-verify", id: lift.id })}>Verify</Button>}
        <Button type="button" variant="danger" onClick={() => setRemove(true)}>Remove</Button>
        {lift.status !== "needs_proof" && <StudioAction action="lift-proof" id={lift.id} label="Request better proof" reason />}
      </>}
    </div>
    <BottomSheet title="Remove lift" open={remove} close={() => setRemove(false)}>
      <form className="form-stack" onSubmit={async (event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const success = await submit({ action: "lift-remove", id: lift.id, category, reason: fields.get("reason") });
        if (success) setRemove(false);
      }}>
        <label className="field">Reason<select value={category} onChange={(event) => setCategory(event.target.value as keyof typeof removalReasons)}>
          {Object.entries(removalReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="field">Details {category === "other" ? "(required)" : "(optional)"}<textarea name="reason" required={category === "other"} maxLength={360} /></label>
        <Button variant="danger" disabled={busy}>Remove lift</Button>
        <Toast message={error ? notice : ""} error />
      </form>
    </BottomSheet>
    <Toast message={!remove ? notice : ""} error={error} />
  </Card>;
}

export function StudioForm({ action, id, children, label, parse }: {
  action: string; id?: string; children: ReactNode; label: string; parse?: "lift-type" | "weight" | "join";
}) {
  const { submit, busy, notice, error } = useStudio();
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    let input: Record<string, unknown> = fields;
    if (parse === "lift-type") input = { ...fields, active: fields.active === "on", frozen: fields.frozen === "on" };
    if (parse === "weight") input = { ...fields, min: Number(fields.min), max: Number(fields.max) };
    if (parse === "join") input = { days: Number(fields.days) };
    await submit({ action, id, ...input });
  }
  return <form className="form-stack" onSubmit={handle}>{children}<Button disabled={busy}>{label}</Button><Toast message={notice} error={error}/></form>;
}
