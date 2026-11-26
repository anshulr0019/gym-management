import { createHmac } from "node:crypto";
import { after } from "next/server";
import { pepper } from "@/lib/auth/secrets";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { notifyOwner } from "@/lib/notifications/owner";
import { adminClient } from "@/lib/supabase/server";
import { currentSite } from "@/lib/site-settings/read";
import { trialInput } from "@/lib/site-settings/trial";
import { whatsApp } from "@/config/site";

export async function POST(request: Request) {
  try {
    const input = await body(request, trialInput);
    if (input.company) return json({ ok: true, chat: null });
    const admin = adminClient();
    if (!admin) throw new HttpError(503, "Online trial requests are being set up. Check the visit page for contact options.");
    const site = await currentSite();
    const weekday = new Date(`${input.day}T12:00:00+05:30`).getUTCDay();
    if (site.hours.length && !site.hours.some((shift) => shift.days.includes(weekday) && input.time >= shift.opens && input.time < shift.closes)) {
      throw new HttpError(400, "Choose a time within the gym’s opening hours.");
    }
    const slot = `${input.day} at ${input.time} IST`;
    const trafficKey = createHmac("sha256", pepper("RATE_LIMIT_PEPPER")).update(`trial:${request.headers.get("cf-connecting-ip") ?? "local"}`).digest("hex");
    const { data, error } = await admin.rpc("submit_trial", { visitor_name: input.name, visitor_phone: input.phone,
      visitor_slot: slot, visitor_goal: input.goal, visitor_source: input.source, traffic_key: trafficKey });
    if (error) dbFailure(error);
    if (typeof data === "string") after(() => notifyOwner({ type: "lead", id: data }));
    return json({ ok: true, chat: whatsApp(site.whatsapp, `Hi KD Fitness, I requested a free trial. Name: ${input.name}. Preferred slot: ${slot}. Goal: ${input.goal}.`) });
  } catch (error) { return failure(error); }
}
