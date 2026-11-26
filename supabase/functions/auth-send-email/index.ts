import { Webhook } from "npm:standardwebhooks@1.0.0";
import { z } from "npm:zod@4.6.7";
import { sendSmtp } from "./smtp.ts";

const event = z.object({
  user: z.object({ email: z.email().max(254) }),
  email_data: z.object({ token: z.string().regex(/^\d{6}$/), email_action_type: z.enum(["signup", "magiclink", "reauthentication"]) }),
});

const headers = { "Cache-Control": "no-store" };
const encoder = new TextEncoder();

function hookError(message: string, code: number) {
  return Response.json({ error: { message, http_code: code } }, { status: code, headers });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return hookError("Method not allowed.", 405);
  const shared = Deno.env.get("AUTH_SEND_EMAIL_HOOK_SECRET");
  const pepper = Deno.env.get("RATE_LIMIT_PEPPER");
  const supabase = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const provider = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("AUTH_FROM_EMAIL");
  if (!shared || !pepper || !supabase || !service || !provider || !from) return hookError("Email delivery is unavailable.", 503);
  if (Number(request.headers.get("Content-Length") ?? 0) > 24_000) return hookError("Invalid request.", 413);
  let verified: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 24_000) return hookError("Invalid request.", 413);
    verified = new Webhook(shared.replace(/^v1,whsec_/, "")).verify(raw, Object.fromEntries(request.headers));
  } catch { return hookError("Invalid hook signature.", 401); }
  const parsed = event.safeParse(verified);
  if (!parsed.success) return hookError("Unsupported email verification request.", 400);
  const { user, email_data: data } = parsed.data;
  try {
    const email = user.email.trim().toLowerCase();
    const key = await crypto.subtle.importKey("raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`otp:${email}`)));
    const emailDigest = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    const grant = await fetch(`${supabase}/rest/v1/rpc/take_otp_slot`, {
      method: "POST",
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email_digest: emailDigest }),
      signal: AbortSignal.timeout(1000),
    });
    if (!grant.ok) return hookError("Email delivery is unavailable.", 503);
    if (!(await grant.json())) return hookError("The hourly limit for sign-in codes has been reached.", 429);
    const template = await Deno.readTextFile(new URL("../../templates/otp.html", import.meta.url));
    const html = template.replace("{{ .Token }}", data.token);
    if ((Deno.env.get("AUTH_EMAIL_TRANSPORT") ?? "smtp") === "smtp") {
      const address = z.email().parse(from.match(/<([^<>]+)>$/)?.[1] ?? from);
      await sendSmtp(email, address, provider, data.token, html);
    } else {
      const delivery = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${provider}`, "Content-Type": "application/json", "Idempotency-Key": `kd-otp/${request.headers.get("webhook-id")}` },
        body: JSON.stringify({ from, to: [email], subject: "Your KD Fitness sign-in code", html, text: `Your KD Fitness sign-in code is ${data.token}.` }),
        signal: AbortSignal.timeout(2700),
      });
      await delivery.body?.cancel();
      if (!delivery.ok) return hookError("Email delivery is temporarily unavailable.", delivery.status === 429 ? 429 : 503);
    }
    return Response.json({}, { headers });
  } catch { return hookError("Email delivery is temporarily unavailable.", 503); }
});
