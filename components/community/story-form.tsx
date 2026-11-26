"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { quoteBackgrounds, quoteFonts } from "@/lib/community/schema";
import { post } from "@/lib/client";
import { uploadImage, uploadVideo } from "@/lib/media/browser";
import { QuoteCard } from "./quote-card";

type Fields = { kind: "quote" | "photo" | "video"; quote: string; background: typeof quoteBackgrounds[number]; font: typeof quoteFonts[number]; attribution: string; alt: string };

export function StoryForm() {
  const router = useRouter();
  const { register, handleSubmit, watch } = useForm<Fields>({ defaultValues: { kind: "quote", quote: "", background: "volt", font: "display", attribution: "", alt: "A moment from training at KD Fitness." } });
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const kind = watch("kind");

  return <form className="form-stack" onSubmit={handleSubmit(async (fields) => {
    if (fields.kind !== "quote" && !file) { setError("Choose a photo or video first."); return; }
    setBusy(true); setError(""); setProgress(0);
    try {
      if (fields.kind === "quote") {
        await post("/api/community", { action: "story-quote", quote: fields.quote, background: fields.background, font: fields.font, attribution: fields.attribution });
      } else if (fields.kind === "photo" && file) {
        const photo = await uploadImage(file, "story_photo", setProgress);
        await post("/api/community", { action: "story-photo", photo: photo.id, alt: fields.alt });
      } else if (file) {
        const video = await uploadVideo(file, "story", setProgress);
        await post("/api/community", { action: "story-video", ...video, alt: fields.alt });
      }
      router.push("/app/stories"); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn’t post the story."); setBusy(false); }
  })}>
    <label className="field">Story type<select {...register("kind")}><option value="quote">Quote</option><option value="photo">Photo</option><option value="video">Video</option></select></label>
    {kind === "quote" ? <>
      <label className="field">Quote<textarea required maxLength={240} {...register("quote")}/></label>
      <div className="input-pair"><label className="field">Background<select {...register("background")}>{quoteBackgrounds.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field">Font<select {...register("font")}>{quoteFonts.map((item) => <option key={item}>{item}</option>)}</select></label></div>
      <label className="field">Attribution (optional)<input maxLength={60} {...register("attribution")}/></label>
      <div className="quote-preview"><QuoteCard quote={watch("quote") || "Your quote goes here."} style={{ background: watch("background"), font: watch("font"), attribution: watch("attribution") }} /></div>
    </> : <>
      <label className="field">{kind === "photo" ? "Story photo" : "Story video"}<input key={kind} type="file" accept={kind === "photo" ? "image/*" : "video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"} onChange={(event) => setFile(event.target.files?.[0])} /></label>
      {kind === "video" && <p className="muted">Up to 15 seconds and 15 MB.</p>}
      <label className="field">Media description<input required maxLength={140} {...register("alt")}/></label>
    </>}
    <p className="muted">Stories are visible to approved members for 24 hours.</p>
    <Link className="text-link" href="/community-guidelines">Community guidelines</Link>
    {busy && kind !== "quote" && <progress value={progress} max={100} aria-label="Story upload progress" />}
    <Button disabled={busy}>{busy ? "Posting…" : "Post story"}</Button>
    <Toast message={error} error />
  </form>;
}
