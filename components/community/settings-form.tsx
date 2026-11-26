"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/primitives";
import { ConfirmDialog, Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";
import { uploadImage } from "@/lib/media/browser";
import type { Profile } from "@/lib/auth/session";

type Fields = { name: string; bio: string; goal: string; mass: number; showMass: boolean; alerts: boolean };

export function SettingsForm({ profile }: { profile: Profile }) {
  const { register, handleSubmit } = useForm<Fields>({ defaultValues: {
    name: profile.display_name, bio: profile.bio, goal: profile.training_goal, mass: profile.bodyweight_kg,
    showMass: profile.show_bodyweight, alerts: profile.notifications_enabled,
  } });
  const router = useRouter();
  const [file, setFile] = useState<File>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  return <form className="form-stack" onSubmit={handleSubmit(async (fields) => {
    setBusy(true);
    try {
      const avatar = file ? (await uploadImage(file, "avatar")).id : undefined;
      await post("/api/community", { action: "settings", ...fields, avatar });
      setError(false); setNotice("Profile saved."); router.refresh();
    } catch (cause) { setError(true); setNotice(cause instanceof Error ? cause.message : "Try again."); }
    finally { setBusy(false); }
  })}>
    <label className="field">Display name<input required maxLength={48} {...register("name")} /></label>
    <label className="field">Avatar<input type="file" accept="image/*" onChange={(event) => setFile(event.target.files?.[0])}/></label>
    <label className="field">Bio<textarea maxLength={150} {...register("bio")} /></label>
    <label className="field">Training goal<input maxLength={120} {...register("goal")} /></label>
    <label className="field">Bodyweight (kg)<input required type="number" min="30" max="350" step=".1" {...register("mass", { valueAsNumber: true })} /></label>
    <label className="field field-check"><input type="checkbox" {...register("showMass")} /> Show my bodyweight to other members</label>
    <label className="field field-check"><input type="checkbox" {...register("alerts")} /> Notify me about reactions, rankings, and announcements</label>
    <Button disabled={busy}>Save profile</Button>
    <Toast message={notice} error={error}/>
  </form>;
}

export function DeleteAccount() {
  const [message, setMessage] = useState("");
  return <div className="stack"><ConfirmDialog title="Delete your account?" label="Delete my account" confirm={async () => {
    try { window.location.assign((await post<{ url: string }>("/api/community", { action: "delete-account", confirm: "DELETE" })).url); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Try again."); }
  }}>This removes your profile and posts and queues your uploaded media for deletion.</ConfirmDialog><Toast message={message} error /></div>;
}
