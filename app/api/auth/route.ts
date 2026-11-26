import { session } from "@/lib/auth/session";
import { authInput, handleSchema } from "@/lib/auth/schemas";
import { joinDigest } from "@/lib/auth/secrets";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { canonicalOrigin } from "@/lib/supabase/config";
import { receptionPath, receptionToken } from "@/lib/operations/check-in";
import { serverClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  try {
    const handle = handleSchema.parse(new URL(request.url).searchParams.get("handle") ?? "");
    const actor = await session();
    if (!actor || actor.profile?.status === "banned") throw new HttpError(403, "Sign in to check a handle.");
    const { data, error } = await actor.db.rpc("handle_available", { candidate: handle });
    if (error) dbFailure(error);
    return json({ available: data });
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") return json({ available: false }, 400);
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    const input = await body(request, authInput);
    const db = await serverClient();
    if (!db) throw new HttpError(503, "Member sign-in is being set up. Check back soon.");
    if (input.action === "google") {
      const callback = new URL("/auth/callback", canonicalOrigin(request));
      const reception = receptionToken(input.reception);
      if (reception) callback.searchParams.set("reception", reception);
      const { data, error } = await db.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.href, skipBrowserRedirect: true },
      });
      if (error || !data.url) throw new HttpError(503, "Google sign-in is unavailable. Try email instead.");
      return json({ url: data.url });
    }
    if (input.action === "send") {
      const { error } = await db.auth.signInWithOtp({ email: input.email, options: { captchaToken: input.captcha } });
      if (error) {
        if (error.status === 429 || error.code === "over_email_send_rate_limit" || error.message.includes("hourly limit")) {
          throw new HttpError(429, "Too many codes requested. Wait before trying again.");
        }
        throw new HttpError(400, "We couldn’t send a code. Check your email and try again.");
      }
      return json({ ok: true });
    }
    if (input.action === "verify") {
      const { error } = await db.auth.verifyOtp({ email: input.email, token: input.code, type: "email" });
      if (error) throw new HttpError(400, "That code is incorrect or expired. Check it or request a new one.");
      const reception = receptionToken(input.reception);
      return json({ url: reception ? receptionPath(reception) : "/app" });
    }
    if (input.action === "signout") {
      await db.auth.signOut({ scope: "local" });
      return json({ url: "/sign-in" });
    }
    const actor = await session();
    if (!actor || actor.profile?.status === "banned") throw new HttpError(403, "This account cannot continue.");
    if (input.action === "profile") {
      const { error } = await actor.db.rpc("complete_profile", {
        candidate: input.handle, name: input.displayName, division_name: input.division,
        weight: input.bodyweight, confirmed_adult: input.adult,
      });
      if (error) dbFailure(error);
      if (input.avatar) {
        const { error: avatarError } = await actor.db.rpc("set_avatar", { upload_id: input.avatar });
        if (avatarError) dbFailure(avatarError);
      }
      return json({ ok: true });
    }
    if (!actor.profile) throw new HttpError(400, "Complete your profile first.");
    if (input.action === "join") {
      const { data, error } = await actor.db.rpc("join_gym", { candidate_digest: joinDigest(input.code) });
      if (error) dbFailure(error);
      if (data === "limited") throw new HttpError(429, "Too many attempts. Try again in an hour.");
      if (data !== "joined") throw new HttpError(400, "That code is incorrect or expired. Ask at reception.");
      return json({ url: "/app" });
    }
    const { error } = await actor.db.rpc("request_membership");
    if (error) dbFailure(error);
    return json({ ok: true });
  } catch (error) { return failure(error); }
}
