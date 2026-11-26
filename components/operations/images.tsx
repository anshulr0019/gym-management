"use client";

import { useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { mediaUrl } from "@/lib/media/shared";
import { row, str } from "@/lib/operations/shared";

type Purpose = "ops_photo" | "ops_signature" | "ops_progress" | "ops_expense";
function webp(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/webp") resolve(blob);
    else reject(new Error("This browser cannot encode the image. Use Chrome or Safari."));
  }, "image/webp", 0.83));
}
async function reencode(file: File) {
  if (!file.type.startsWith("image/") || file.size > 16_000_000) throw new Error("Choose a photo under 16 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await webp(canvas);
  } finally { bitmap.close(); }
}
async function upload(id: string, purpose: Purpose, image: Blob) {
  const response = await fetch(`/api/operations/image?${new URLSearchParams({ id, purpose })}`, {
    method: "POST", headers: { "Content-Type": "image/webp" }, body: image,
  });
  const data = row(await response.json());
  if (!response.ok) throw new Error(str(data.error) || "Could not save this image.");
  return str(data.key);
}

export function PrivatePhoto({ image, description }: { image: string; description: string }) {
  if (!image.startsWith("members/")) return null;
  return <a href={mediaUrl(image)} target="_blank" rel="noopener noreferrer"><img loading="lazy" className="ops-private-image"
    src={mediaUrl(image)} width={240} height={160} alt={description}/></a>;
}

export function ImageUpload({ id, purpose, label, current }: { id: string; purpose: Exclude<Purpose, "ops_signature">; label: string; current?: string }) {
  const [photo, setPhoto] = useState(current ?? "");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function choose(file?: File) {
    if (!file) return;
    setBusy(true); setStatus("");
    try { setPhoto(await upload(id, purpose, await reencode(file))); setStatus("Image saved."); router.refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "Could not upload image."); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    {photo && <PrivatePhoto image={photo} description={label}/>}
    <label>{label}<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={event => void choose(event.target.files?.[0])}/></label>
    {status && <p role="status">{status}</p>}
  </div>;
}

export function SignaturePad({ id, current }: { id: string; current?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const [changed, setChanged] = useState(false);
  const [signature, setSignature] = useState(current ?? "");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  function coords(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return [
      (event.clientX - bounds.left) * event.currentTarget.width / bounds.width,
      (event.clientY - bounds.top) * event.currentTarget.height / bounds.height,
    ] as const;
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (pointer.current !== null) return;
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = event.pointerId;
    context.beginPath(); context.moveTo(...coords(event)); context.strokeStyle = "#161616"; context.lineWidth = 4; context.lineCap = "round";
  }
  function draw(event: PointerEvent<HTMLCanvasElement>) {
    const context = event.currentTarget.getContext("2d");
    if (pointer.current !== event.pointerId || !context) return;
    context.lineTo(...coords(event)); context.stroke(); setChanged(true);
  }
  function clear() {
    if (!canvas.current) return;
    canvas.current.getContext("2d")?.clearRect(0, 0, canvas.current.width, canvas.current.height);
    pointer.current = null; setChanged(false);
  }
  return <div className="stack">
    <p className="muted">Ask the member to review their health declaration and sign below.</p>
    {signature && <PrivatePhoto image={signature} description="Saved health declaration signature"/>}
    <canvas ref={canvas} width={640} height={210} className="ops-signature" aria-label="Health declaration signature area"
      onPointerDown={start} onPointerMove={draw} onPointerUp={() => { pointer.current = null; }} onPointerCancel={() => { pointer.current = null; }}/>
    <div className="ops-button-row">
      <button type="button" className="button button--ghost" onClick={clear} disabled={busy}>Clear</button>
      <button type="button" className="button button--accent" disabled={!changed || busy} onClick={async () => {
        if (!canvas.current) return;
        setBusy(true); setStatus("");
        try { setSignature(await upload(id, "ops_signature", await webp(canvas.current))); clear(); setStatus("Signature saved."); router.refresh(); }
        catch (error) { setStatus(error instanceof Error ? error.message : "Could not save signature."); }
        finally { setBusy(false); }
      }}>Save signature</button>
    </div>{status && <p role="status">{status}</p>}
  </div>;
}
