import { z } from "zod";
import { session } from "@/lib/auth/session";
import { json, failure, HttpError, sameOrigin } from "@/lib/http";
import { putPrivateImage } from "@/lib/media/r2";
import { validatedSignature } from "@/lib/media/shared";
import { opsFailure } from "@/lib/operations/server";
import { row, str } from "@/lib/operations/shared";
import { adminClient } from "@/lib/supabase/server";

const options = z.object({ id: z.uuid(), purpose: z.enum(["ops_photo", "ops_signature", "ops_progress", "ops_expense"]) });
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const query = options.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success || request.headers.get("content-type") !== "image/webp") throw new HttpError(400, "Choose a supported image.");
    const actor = await session();
    const service = adminClient();
    if (!actor?.profile || actor.profile.status !== "active") throw new HttpError(403, "Sign in to upload images.");
    if (!service) throw new HttpError(503, "Media storage is being set up.");
    const reader = request.body?.getReader();
    if (!reader) throw new HttpError(400, "Missing image.");
    const bytes = new Uint8Array(2_000_000);
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.length > bytes.length) { await reader.cancel(); throw new HttpError(413, "Choose an image under 2 MB."); }
      bytes.set(chunk.value, size); size += chunk.value.length;
    }
    const image = bytes.subarray(0, size);
    if (size < 16 || !validatedSignature("image/webp", image)) throw new HttpError(400, "Invalid WebP image.");
    const { data, error } = await service.rpc("operations_reserve_image", { actor: actor.user.id, purpose_name: query.data.purpose,
      target: query.data.id, byte_count: size, budget: Number(process.env.MEDIA_BUDGET_BYTES || "8500000000") });
    if (error) opsFailure(error);
    const reservation = row(data);
    await putPrivateImage(str(reservation.key), image);
    const { data: ready, error: finishError } = await service.rpc("finish_upload", { actor: actor.user.id, upload_id: reservation.id });
    if (finishError) opsFailure(finishError);
    if (!ready) throw new HttpError(409, "Image upload expired. Try again.");
    const { data: attached, error: attachError } = await actor.db.rpc("operations_write", { action: "image.attach",
      payload: { ...query.data, upload_id: reservation.id }, request_id: crypto.randomUUID() });
    if (attachError) opsFailure(attachError);
    return json(attached);
  } catch (error) { return failure(error); }
}
