"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";
import { gymDay } from "@/lib/leaderboard/math";
import { uploadImage } from "@/lib/media/browser";

type Fields = { kind: "physique" | "progress"; visibility: "members" | "public"; consent: boolean; caption: string; descriptions: string[]; dates: string[] };

export function PostForm() {
  const router = useRouter();
  const { register, handleSubmit, watch } = useForm<Fields>({ defaultValues: { kind: "physique", visibility: "members", consent: false, caption: "" } });
  const [files, setFiles] = useState<File[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const kind = watch("kind");
  const visibility = watch("visibility");

  return <form className="form-stack" onSubmit={handleSubmit(async (fields) => {
    if (fields.kind === "progress" ? files.length !== 2 : files.length < 1 || files.length > 4) {
      setNotice(fields.kind === "progress" ? "Choose exactly two photos, in before-and-after order." : "Choose one to four photos."); return;
    }
    if (visibility === "public" && !fields.consent) { setNotice("Confirm permission to share publicly."); return; }
    setBusy(true);
    setNotice("");
    try {
      const photos = await Promise.all(files.map(async (file, index) => ({
        ...await uploadImage(file, "post_photo"),
        alt: fields.descriptions[index],
        date: fields.kind === "progress" ? fields.dates[index] : undefined,
      })));
      await post("/api/community", { action: "post", kind: fields.kind, caption: fields.caption, visibility, consent: fields.consent, photos });
      router.push("/app");
      router.refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Try again."); setBusy(false); }
  }, () => setNotice("Check the required photo details."))}>
    <label className="field">Post type<select {...register("kind")}><option value="physique">Physique photos</option><option value="progress">Before and after</option></select></label>
    <label className="field">Photos<input type="file" accept="image/*" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, 5))}/></label>
    <div className="stack">{files.map((file, index) => <div className="card stack" key={`${file.name}-${index}`}>
      <label className="field">{kind === "progress" ? index === 0 ? "Before photo description" : "After photo description" : `Photo ${index + 1} description`}
        <input required maxLength={140} defaultValue={kind === "progress" ? index === 0 ? "Before training progress" : "After training progress" : "Member training progress"}
          {...register(`descriptions.${index}`, { required: true, maxLength: 140 })}/></label>
      {kind === "progress" && <label className="field">Photo date<input type="date" required max={gymDay()} {...register(`dates.${index}`)}/></label>}
    </div>)}</div>
    <label className="field">Caption (optional)<textarea maxLength={300} {...register("caption")}/></label>
    <label className="field">Visibility<select {...register("visibility")}><option value="members">Members only</option><option value="public">Public if featured by the owner</option></select></label>
    {visibility === "public" && <label className="field field-check"><input type="checkbox" {...register("consent")}/> I have permission for these photos to appear on the gym website.</label>}
    <Link className="text-link" href="/community-guidelines">Community guidelines</Link>
    <Button disabled={busy}>{busy ? "Uploading photos…" : "Share progress"}</Button>
    <Toast message={notice} error />
  </form>;
}
