import { z } from "zod";
import { canPost, session } from "@/lib/auth/session";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { fetchMedia, presignPut } from "@/lib/media/r2";
import { isVideo, maximumBytes, purposes, validatedSignature, videoTypes } from "@/lib/media/shared";
import { adminClient } from "@/lib/supabase/server";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("presign"), purpose: z.enum(purposes), size: z.int().min(1).max(25_000_000), mime: z.enum(["image/webp", ...videoTypes]) }),
  z.object({ action: z.literal("finish"), id: z.uuid() }),
]);

export async function POST(request: Request) {
  try {
    const input = await body(request, schema);
    const actor = await session();
    if (!actor || actor.profile?.status === "banned") throw new HttpError(403, "Sign in to upload.");
    const admin = adminClient();
    if (!admin) throw new HttpError(503, "Media storage is being set up.");
    if (input.action === "presign") {
      if (input.purpose !== "avatar" && !canPost(actor.profile)) throw new HttpError(403, "Only approved members can upload this media.");
      if (input.size > maximumBytes(input.purpose) || isVideo(input.purpose) === (input.mime === "image/webp")) {
        throw new HttpError(400, "That file type or size does not match the upload limits.");
      }
      const { data, error } = await admin.rpc("reserve_upload", { actor: actor.user.id, purpose_name: input.purpose,
        mime_type: input.mime, byte_count: input.size, budget: Number(process.env.MEDIA_BUDGET_BYTES ?? 8_500_000_000) }).single<{ id: string; key: string }>();
      if (error) dbFailure(error);
      if (!data) throw new HttpError(503, "Upload space is unavailable.");
      return json({ id: data.id, url: await presignPut(data.key, input.mime, input.size) });
    }
    const { data, error } = await admin.rpc("inspect_upload", { actor: actor.user.id, upload_id: input.id })
      .maybeSingle<{ key: string; mime: string; bytes: number; purpose: string; state: string }>();
    if (error) dbFailure(error);
    if (!data) throw new HttpError(404, "That upload expired. Select the file again.");
    if (data.purpose !== "avatar" && !canPost(actor.profile)) throw new HttpError(403, "That upload requires approved membership.");
    if (data.state === "ready") return json({ id: input.id });
    const object = await fetchMedia(data.key, "GET", "bytes=0-15");
    const total = Number(object.headers.get("Content-Range")?.split("/").at(-1));
    if (object.status !== 206 || total !== data.bytes || object.headers.get("Content-Type") !== data.mime) {
      await object.body?.cancel();
      throw new HttpError(400, "The uploaded file could not be verified. Try a new file.");
    }
    if (!validatedSignature(data.mime, new Uint8Array(await object.arrayBuffer()))) {
      throw new HttpError(400, "The file contents do not match its format.");
    }
    const result = await admin.rpc("finish_upload", { actor: actor.user.id, upload_id: input.id });
    if (result.error) dbFailure(result.error);
    if (!result.data) throw new HttpError(409, "That upload expired. Select the file again.");
    return json({ id: input.id });
  } catch (error) { return failure(error); }
}
