export const purposes = ["avatar", "lift_video", "lift_poster", "post_photo", "story_photo", "story_video", "story_poster"] as const;
export type Purpose = typeof purposes[number];
export const videoTypes = ["video/mp4", "video/quicktime", "video/webm"] as const;
export const mediaKey = /^(?:media|stories|members)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function mediaUrl(key: string) { return `/api/media/${key}`; }
export function maximumBytes(purpose: Purpose) {
  if (purpose === "lift_video") return 25_000_000;
  if (purpose === "story_video") return 15_000_000;
  return 2_000_000;
}
export function isVideo(purpose: Purpose) { return purpose.endsWith("_video"); }

export function validatedSignature(type: string, bytes: Uint8Array) {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (type === "image/webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (type === "video/webm") return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  return (type === "video/mp4" || type === "video/quicktime") && ascii(4, 8) === "ftyp";
}
