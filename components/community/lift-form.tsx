"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Toast } from "@/components/ui/controls";
import { Badge, Button, ButtonLink } from "@/components/ui/primitives";
import { post } from "@/lib/client";
import { gymDay } from "@/lib/leaderboard/math";
import type { LiftType } from "@/lib/leaderboard/board";
import { uploadVideo } from "@/lib/media/browser";

type Fields = { type: string; weight: number; reps: number; mass: number; date: string; note: string; alt: string };

export function LiftForm({ types, bodyweight, replace }: { types: LiftType[]; bodyweight: number; replace?: string }) {
  const { register, handleSubmit } = useForm<Fields>({ defaultValues: { reps: 1, mass: bodyweight, date: gymDay(), note: "", alt: "Member performing the named lift." } });
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ pr: boolean; single: boolean }>();
  const abort = useRef<AbortController | null>(null);
  const cached = useRef<{ file: File; video: string; poster: string } | null>(null);

  if (success) return <div className={`card stack ${success.pr ? "celebration" : ""}`}>
    <div className="row"><Badge type="unverified" />{success.pr && <Badge type="pr" />}</div><h2>Lift logged.</h2><p>{success.single ? "Your single is eligible for the member board. The podium requires verification." : "Your training set is saved to your profile."}</p>
    <ButtonLink href="/app/leaderboard">View leaderboard</ButtonLink>
  </div>;

  return <form className="form-stack" onSubmit={handleSubmit(async (fields) => {
    if (!file) { setMessage("Choose a proof video first."); return; }
    setBusy(true);
    setMessage("");
    setProgress(0);
    abort.current = new AbortController();
    try {
      if (cached.current?.file !== file) {
        cached.current = { file, ...await uploadVideo(file, "lift", setProgress, abort.current.signal) };
      }
      const { video, poster } = cached.current;
      const result = await post<{ value: { pr?: boolean } | string | null }>("/api/community", replace ? { action: "replace-proof", id: replace, alt: fields.alt, video, poster } : { action: "lift", ...fields, video, poster });
      setSuccess({ pr: typeof result.value === "object" && result.value?.pr === true, single: replace ? true : fields.reps === 1 });
      const broadcast = new BroadcastChannel("kd-board");
      broadcast.postMessage("change");
      broadcast.close();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }, () => setMessage("Check the required lift fields."))}>
    {!replace && <>
      <label className="field">Lift<select required {...register("type")}>{types.filter((type) => !type.frozen).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
      <div className="input-pair"><label className="field">Weight (kg)<input type="number" required min=".5" max="999" step=".5" inputMode="decimal" {...register("weight", { valueAsNumber: true, required: true })} /></label>
        <label className="field">Reps<input type="number" required min="1" max="30" inputMode="numeric" {...register("reps", { valueAsNumber: true })} /></label></div>
      <div className="input-pair"><label className="field">Bodyweight (kg)<input type="number" min="30" max="350" step=".1" {...register("mass", { valueAsNumber: true })} /></label>
        <label className="field">Performed on<input type="date" required max={gymDay()} min={gymDay(new Date(Date.now()-30*86_400_000))} {...register("date")} /></label></div>
      <label className="field">Note (optional)<textarea maxLength={300} {...register("note")} /></label>
    </>}
    <label className="field">Proof video<input type="file" accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm" onChange={(event) => setFile(event.target.files?.[0])} /></label>
    <p className="muted">MP4, MOV or WebM. Up to 30 seconds and 25 MB.</p>
    <label className="field">Video description<input maxLength={140} required {...register("alt")} /></label>
    <Link className="text-link" href="/community-guidelines">Community guidelines</Link>
    {busy && <div className="row"><div className="upload-ring" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
      style={{ "--progress": `${progress}%` } as React.CSSProperties}><span>{progress}%</span></div><Button type="button" variant="ghost" onClick={() => abort.current?.abort()}>Cancel upload</Button></div>}
    <Button disabled={busy}>{replace ? "Replace proof" : "Log lift"}</Button>
    <Toast message={message} error />
  </form>;
}
