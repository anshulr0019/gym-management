import "server-only";
import { z } from "zod";

type OwnerEvent = { type: "lead" | "report" | "cash"; id: string };
export interface OwnerNotifier { notify(event: OwnerEvent): Promise<void> }

class ResendOwnerNotifier implements OwnerNotifier {
  async notify({ type, id }: OwnerEvent) {
    const { RESEND_API_KEY: token, AUTH_FROM_EMAIL: sender, OWNER_NOTIFICATION_EMAIL: target, SITE_URL: origin } = process.env;
    if (!token || !sender || !origin || !z.email().safeParse(target).success) return;
    const subject = type === "lead" ? "KD Fitness: new free trial request" : type === "cash" ? "KD Fitness: cash closed" : "KD Fitness: new moderation report";
    const path = type === "lead" ? "/studio/leads" : type === "cash" ? "/studio/cash" : "/studio/moderation";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": `kd-${type}-${id}` },
      body: JSON.stringify({ from: sender, to: [target], subject, text: `Open the authenticated KD Fitness Studio to review it.\n${new URL(path, origin)}` }),
      signal: AbortSignal.timeout(3500),
    });
    await response.body?.cancel();
    if (!response.ok) console.warn("KD Fitness owner email rejected", response.status);
  }
}

const notifier: OwnerNotifier = new ResendOwnerNotifier();
export async function notifyOwner(event: OwnerEvent) {
  try { await notifier.notify(event); }
  catch { console.warn("KD Fitness owner email delivery unavailable"); }
}
