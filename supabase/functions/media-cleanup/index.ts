import { AwsClient } from "npm:aws4fetch@1.0.20";
import { z } from "npm:zod@4.6.7";

const objectSchema = z.array(z.object({ object_key: z.string().regex(/^(media|stories|members)\/[0-9a-f-]{36}$/) }));
const encoder = new TextEncoder();

async function authorized(header: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const tagged = await crypto.subtle.sign("HMAC", key, encoder.encode(`Bearer ${secret}`));
  return crypto.subtle.verify("HMAC", key, tagged, encoder.encode(header));
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const secret = Deno.env.get("MEDIA_CLEANUP_SECRET");
  if (!secret || !(await authorized(request.headers.get("Authorization") ?? "", secret))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const supabase = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const account = Deno.env.get("R2_ACCOUNT_ID");
  const bucket = Deno.env.get("R2_BUCKET_NAME");
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID");
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY");
  if (!supabase || !service || !account || !bucket || !accessKeyId || !secretAccessKey) {
    return Response.json({ error: "Cleanup configuration missing" }, { status: 503 });
  }
  const rpc = (fn: string, args: object) => fetch(`${supabase}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${service}`, apikey: service, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(4000),
  });
  const storage = new AwsClient({ accessKeyId, secretAccessKey, region: "auto", service: "s3", retries: 0 });
  try {
    const head = await rpc("take_media_deletions", { max_items: 120 });
    if (!head.ok) return Response.json({ error: "Cleanup queue unavailable" }, { status: 503 });
    const queued = objectSchema.parse(await head.json());
    let deleted = 0;
    for (let position = 0; position < queued.length; position += 12) {
      const batch = queued.slice(position, position + 12);
      const results = await Promise.allSettled(batch.map(async ({ object_key }) => {
        const object = await storage.fetch(`https://${account}.r2.cloudflarestorage.com/${bucket}/${object_key}`, { method: "DELETE", signal: AbortSignal.timeout(6000) });
        await object.body?.cancel();
        if (!object.ok && object.status !== 404) return false;
        const confirmed = await rpc("confirm_media_deletion", { object_key });
        await confirmed.body?.cancel();
        return confirmed.ok;
      }));
      deleted += results.filter((entry) => entry.status === "fulfilled" && entry.value).length;
    }
    return Response.json({ attempted: queued.length, deleted });
  } catch {
    return Response.json({ error: "Cleanup can be retried" }, { status: 503 });
  }
});
