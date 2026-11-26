import { z } from "zod";
import { session } from "@/lib/auth/session";
import { failure, HttpError, privateHeaders } from "@/lib/http";
import { fetchMedia } from "@/lib/media/r2";
import { mediaKey } from "@/lib/media/shared";
import { publicClient } from "@/lib/supabase/server";

export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  try {
    const parsed = z.string().regex(mediaKey).safeParse((await params).key.join("/"));
    const range = request.headers.get("Range");
    if (!parsed.success || (range && !/^bytes=(?:\d{1,10}-\d{0,10}|-\d{1,10})$/.test(range))) throw new HttpError(404, "Media unavailable.");
    const key = parsed.data;
    const actor = await session();
    const db = actor?.db ?? publicClient();
    if (!db) throw new HttpError(404, "Media unavailable.");
    const { data: allowed } = await db.rpc(key.startsWith("members/") ? "operations_image_access" : "media_access", { object_key: key });
    if (!allowed) throw new HttpError(404, "Media unavailable.");
    if (process.env.NODE_ENV === "development" && /^http:\/\/(localhost|127\.0\.0\.1):/.test(process.env.SUPABASE_URL ?? "")) {
      const placeholder = /^media\/d([235])000000-0000-4000-8000-(\d{12})$/.exec(key);
      if (placeholder) {
        const name = placeholder[1] === "2" ? "proof.webm" : placeholder[1] === "3" ? "proof.png" :
          Number(placeholder[2]) % 10 === 0 ? "before.png" : "after.png";
        return new Response(null, { status: 302, headers: { ...privateHeaders, Location: `/demo/${name}` } });
      }
    }
    const result = await fetchMedia(key, "GET", range ?? undefined);
    if (!result.ok && result.status !== 416) {
      await result.body?.cancel();
      throw new HttpError(404, "Media unavailable.");
    }
    const headers = new Headers(privateHeaders);
    for (const name of ["Content-Type", "Content-Range", "Content-Length", "Accept-Ranges"]) {
      const value = result.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    return new Response(result.body, { status: result.status, headers });
  } catch (error) { return failure(error); }
}
