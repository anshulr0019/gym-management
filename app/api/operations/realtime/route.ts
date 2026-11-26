import { failure, HttpError, json } from "@/lib/http";
import { operationsActor } from "@/lib/operations/server";
import { supabaseConfig } from "@/lib/supabase/config";

export async function GET() {
  try {
    const actor = await operationsActor();
    if (!actor?.role || !["owner", "manager", "front_desk"].includes(actor.role)) {
      throw new HttpError(403, "Sign in as reception staff.");
    }
    const config = supabaseConfig();
    // getUser was verified by operationsActor before reading the current session token.
    const { data } = await actor.db.auth.getSession();
    if (!config || !data.session) throw new HttpError(503, "Live reception is unavailable.");
    return json({ ...config, token: data.session.access_token, expiresAt: data.session.expires_at });
  } catch (error) { return failure(error); }
}
