"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Button, Stepper } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";
import type { Profile } from "@/lib/auth/session";

type Fields = { displayName: string; handle: string; division: "men" | "women" | "open"; bodyweight: number; adult: boolean; code: string };
export function Onboarding({ profile, requested }: { profile: Profile | null; requested: boolean }) {
  const [step, setStep] = useState(profile ? 3 : 1);
  const [pending, setPending] = useState(requested);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatar, setAvatar] = useState<File | null>(null);
  const touch = useRef(0);
  const { register, handleSubmit, trigger, watch } = useForm<Fields>({
    defaultValues: { displayName: profile?.display_name, handle: profile?.handle, division: profile?.division ?? "open", bodyweight: profile?.bodyweight_kg },
  });
  const handle = watch("handle");

  useEffect(() => {
    if (!handle || !/^[a-zA-Z0-9_]{3,24}$/.test(handle)) { setAvailable(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/auth?handle=${encodeURIComponent(handle)}`, { signal: controller.signal });
        if (response.ok) setAvailable((await response.json()).available);
      } catch { /* The save action checks uniqueness if the preview is unavailable. */ }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [handle]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }

  async function next() {
    if (step === 1 && await trigger(["displayName", "handle"])) {
      if (available === false) { setMessage("That handle is taken. Try another."); return; }
      setMessage("");
      setStep(2);
    }
  }

  const submit = handleSubmit(async (fields) => {
    if (step === 1) { await next(); return; }
    if (step === 2) {
      await perform(async () => {
        let upload: string | undefined;
        if (avatar) {
          const { uploadImage } = await import("@/lib/media/browser");
          upload = (await uploadImage(avatar, "avatar")).id;
        }
        await post("/api/auth", { action: "profile", ...fields, avatar: upload });
        setStep(3);
      });
      return;
    }
    await perform(async () => {
      const result = await post<{ url: string }>("/api/auth", { action: "join", code: fields.code });
      window.location.assign(result.url);
    });
  }, () => setMessage("Complete the required fields to continue."));

  return <form className="form-stack" onSubmit={submit} onTouchStart={(event) => { touch.current = event.touches[0].clientX; }} onTouchEnd={(event) => {
    const distance = event.changedTouches[0].clientX - touch.current;
    if (distance < -85 && step === 1) void next();
    if (distance > 85 && step === 2) setStep(1);
  }}>
    <Stepper current={step} total={3} />
    {step === 1 && <>
      <h1>Your name on the board.</h1>
      <label className="field">Display name<input autoComplete="nickname" {...register("displayName", { required: true, minLength: 2, maxLength: 48 })} /></label>
      <label className="field">Handle<input aria-describedby="handle-availability" autoComplete="off" autoCapitalize="none" placeholder="kd_lifter" {...register("handle", { required: true, pattern: /^[a-zA-Z0-9_]{3,24}$/ })} /></label>
      <p id="handle-availability" role="status" className="muted">{available === null ? "Use 3–24 letters, numbers or underscores." : available ? "Handle available." : "Handle already taken."}</p>
      <label className="field">Avatar photo (optional)<input type="file" accept="image/*" onChange={(event) => setAvatar(event.target.files?.[0] ?? null)} /></label>
      <Button type="button" onClick={() => void next()}>Continue</Button>
    </>}
    {step === 2 && <>
      <h1>Set your baseline.</h1>
      <label className="field">Division<select {...register("division")}><option value="men">Men</option><option value="women">Women</option><option value="open">Open / prefer not to say</option></select></label>
      <label className="field">Bodyweight (kg)<input type="number" inputMode="decimal" min="30" max="350" step="0.1" {...register("bodyweight", { valueAsNumber: true, required: true, min: 30, max: 350 })} /></label>
      <label className="field field-check"><input type="checkbox" {...register("adult", { required: true })}/> I confirm I am 18 or older.</label>
      <div className="form-actions"><Button variant="ghost" type="button" onClick={() => setStep(1)}>Back</Button><Button disabled={busy}>Save profile</Button></div>
    </>}
    {step === 3 && <>
      <h1>Get on the floor.</h1>
      <p>Enter the gym join code from reception or request approval from the owner.</p>
      <label className="field">Gym join code<input maxLength={16} autoComplete="off" autoCapitalize="characters" {...register("code")} /></label>
      <Button disabled={busy}>Join the gym</Button>
      <Button type="button" variant="ghost" disabled={busy || pending} onClick={() => void perform(async () => {
        await post("/api/auth", { action: "request" });
        setPending(true);
      })}>{pending ? "Approval requested" : "Request approval"}</Button>
      {pending && <p role="status">Your request is with the gym owner. Come back after they approve it.</p>}
    </>}
    <Toast message={message} error />
  </form>;
}

export function SignOut() {
  const [error, setError] = useState("");
  return <><Button type="button" variant="ghost" onClick={async () => {
    try { window.location.assign((await post<{ url: string }>("/api/auth", { action: "signout" })).url); }
    catch { setError("Sign-out couldn’t finish. Try again."); }
  }}>Sign out</Button><Toast message={error} error /></>;
}
