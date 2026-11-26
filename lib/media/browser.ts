import { post } from "@/lib/client";
import { maximumBytes, type Purpose } from "./shared";
import { scrubIsoMedia, scrubWebm } from "./video-metadata";

type Progress = (value: number) => void;

function webp(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image processing is unavailable on this device.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise<{ blob: Blob; width: number; height: number }>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === "image/webp") resolve({ blob, width: canvas.width, height: canvas.height });
      else reject(new Error("This browser cannot create a WebP image."));
    }, "image/webp", .8);
  });
}

async function put(blob: Blob, purpose: Purpose, progress?: Progress, signal?: AbortSignal) {
  if (blob.size > maximumBytes(purpose)) throw new Error(`Use a file under ${maximumBytes(purpose) / 1_000_000} MB.`);
  signal?.throwIfAborted();
  const signed = await post<{ id: string; url: string }>("/api/media/upload", { action: "presign", purpose, size: blob.size, mime: blob.type });
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const upload = new XMLHttpRequest();
    const cancel = () => upload.abort();
    if (progress) upload.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) progress(Math.round(100 * event.loaded / event.total));
    });
    upload.addEventListener("load", () => upload.status >= 200 && upload.status < 300 ? resolve() : reject(new Error("Upload rejected. Select the file and try again.")));
    upload.addEventListener("error", () => reject(new Error("Upload interrupted. Check your connection.")));
    upload.addEventListener("abort", () => reject(new Error("Upload cancelled.")));
    upload.addEventListener("loadend", () => signal?.removeEventListener("abort", cancel));
    upload.open("PUT", signed.url);
    upload.setRequestHeader("Content-Type", blob.type);
    upload.setRequestHeader("If-None-Match", "*");
    signal?.addEventListener("abort", cancel, { once: true });
    upload.send(blob);
  });
  signal?.throwIfAborted();
  return post<{ id: string }>("/api/media/upload", { action: "finish", id: signed.id });
}

export async function uploadImage(file: File, purpose: "avatar" | "post_photo" | "story_photo", progress?: Progress, signal?: AbortSignal) {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif|gif)$/.test(file.type) || file.size > 30_000_000) throw new Error("Choose a supported photo under 30 MB.");
  let image: ImageBitmap;
  try { image = await createImageBitmap(file); }
  catch { throw new Error("This photo could not be opened. Try a JPEG, PNG or WebP."); }
  try {
    const { blob, width, height } = await webp(image, image.width, image.height);
    return { ...await put(blob, purpose, progress, signal), width, height };
  } finally { image.close(); }
}

export async function uploadVideo(file: File, purpose: "lift" | "story", progress?: Progress, signal?: AbortSignal) {
  const mime = file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : /\.webm$/i.test(file.name) ? "video/webm" : /\.mp4$/i.test(file.name) ? "video/mp4" : "");
  if (!["video/mp4", "video/quicktime", "video/webm"].includes(mime)) throw new Error("Choose an MP4, MOV or WebM video.");
  const limit = purpose === "lift" ? 30 : 15;
  if (file.size > maximumBytes(`${purpose}_video`)) throw new Error(`Choose a video under ${maximumBytes(`${purpose}_video`) / 1_000_000} MB.`);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const localUrl = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The video could not be read. Try an H.264 MP4.")), 7000);
      video.onloadeddata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error("This device cannot play that video. Try an H.264 MP4.")); };
      video.src = localUrl;
    });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > limit) throw new Error(`Video must be ${limit} seconds or shorter.`);
    const poster = await webp(video, video.videoWidth, video.videoHeight);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (mime === "video/webm") scrubWebm(bytes);
    else scrubIsoMedia(bytes);
    signal?.throwIfAborted();
    const result = await put(new Blob([bytes], { type: mime }), `${purpose}_video`, progress, signal);
    const cover = await put(poster.blob, `${purpose}_poster`, undefined, signal);
    return { video: result.id, poster: cover.id };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(localUrl);
  }
}
