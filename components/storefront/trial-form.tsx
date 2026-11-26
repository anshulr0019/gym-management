"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button, ButtonLink, Card } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { gymDay } from "@/lib/leaderboard/math";
import { post } from "@/lib/client";
import { sources } from "@/lib/site-settings/trial";

type Fields = { name: string; phone: string; day: string; time: string; goal: string; source: string; company: string };
export function TrialForm() {
  const { register, handleSubmit } = useForm<Fields>();
  const [done, setDone] = useState<{ chat: string | null }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (done) return <Card className="stack"><h2>Trial requested.</h2><p>Reception will contact you to confirm your slot. Bring water and shoes you can train in.</p>
    {done.chat && <ButtonLink href={done.chat}>Also message us on WhatsApp</ButtonLink>}<ButtonLink href="/visit" variant="ghost">Plan your visit</ButtonLink>
  </Card>;
  return <form className="form-stack" onSubmit={handleSubmit(async (values) => {
    setBusy(true); setError("");
    try { setDone(await post<{ chat: string | null }>("/api/trial", values)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Try again."); }
    finally { setBusy(false); }
  })}>
    <label className="field">Full name<input autoComplete="name" required maxLength={80} {...register("name")}/></label>
    <label className="field">Mobile number<input type="tel" autoComplete="tel" inputMode="tel" required placeholder="+91" maxLength={23} {...register("phone")}/></label>
    <div className="input-pair">
      <label className="field">Preferred day<input type="date" min={gymDay()} max={gymDay(new Date(Date.now()+30*86_400_000))} required {...register("day")}/></label>
      <label className="field">Preferred time (IST)<input required type="time" {...register("time")}/></label>
    </div>
    <label className="field">What are you training for?<textarea required maxLength={160} {...register("goal")}/></label>
    <label className="field">How did you find us?<select {...register("source")} required>{sources.map((source) => <option key={source}>{source}</option>)}</select></label>
    <div hidden><label>Company<input tabIndex={-1} autoComplete="off" {...register("company")}/></label></div>
    <p className="muted">The gym uses these details to respond to your request. <Link href="/privacy" className="text-link">Privacy policy</Link></p>
    <Button disabled={busy}>{busy ? "Sending request…" : "Request my free trial"}</Button>
    <Toast message={error} error />
  </form>;
}
