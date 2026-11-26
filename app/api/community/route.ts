import { after } from "next/server";
import { z } from "zod";
import { canPost, session } from "@/lib/auth/session";
import { communityInput } from "@/lib/community/schema";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { notifyOwner } from "@/lib/notifications/owner";
import { adminClient } from "@/lib/supabase/server";

const querySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("feed"), time: z.iso.datetime({ offset: true }).optional(), id: z.uuid().optional() }),
  z.object({ type: z.literal("viewers"), id: z.uuid() }),
  z.object({ type: z.literal("comments"), id: z.uuid() }),
  z.object({ type: z.literal("stories") }),
]);

export async function GET(request: Request) {
  try {
    const input = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!input.success) throw new HttpError(400, "Invalid request.");
    const actor = await session();
    if (!actor || !canPost(actor.profile)) throw new HttpError(403, "Approved membership required.");
    const query = input.data;
    if (query.type === "comments") {
      const { data, error } = await actor.db.from("comments").select("id,body,created_at").eq("post_id", query.id).order("created_at").limit(80);
      if (error) dbFailure(error);
      return json({ items: data ?? [] });
    }
    const result = query.type === "feed" ? await actor.db.rpc("feed_page", { cursor_time: query.time ?? null, cursor_id: query.id ?? null }) :
      query.type === "stories" ? await actor.db.rpc("active_stories") :
        await actor.db.rpc("story_viewer_list", { item: query.id });
    if (result.error) dbFailure(result.error);
    return json({ items: result.data ?? [] });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const input = await body(request, communityInput);
    const actor = await session();
    if (!actor) throw new HttpError(403, "Sign in to continue.");
    if (input.action === "delete-account") {
      if (actor.profile?.role === "owner") throw new HttpError(409, "Transfer gym ownership before deleting this account.");
      const admin = adminClient();
      if (!admin) throw new HttpError(503, "Account deletion is temporarily unavailable.");
      const prepare = await admin.rpc("prepare_account_deletion", { actor: actor.user.id });
      if (prepare.error) dbFailure(prepare.error);
      const deleted = await admin.auth.admin.deleteUser(actor.user.id);
      if (deleted.error) throw new HttpError(503, "Deletion didn’t finish. You can retry from the account screen.");
      await actor.db.auth.signOut({ scope: "local" });
      return json({ url: "/" });
    }
    if (!canPost(actor.profile)) throw new HttpError(403, "Only approved members can use this action.");
    const { db } = actor;
    let result;
    switch (input.action) {
      case "lift":
        result = await db.rpc("submit_lift", { type_id: input.type, weight: input.weight, repetitions: input.reps, mass: input.mass,
          performed: input.date, video: input.video, poster: input.poster, description: input.alt, remarks: input.note });
        break;
      case "replace-proof":
        result = await db.rpc("replace_lift_proof", { lift: input.id, video: input.video, poster: input.poster, description: input.alt });
        break;
      case "report":
        result = await db.rpc("report_content", { kind: input.type, item: input.id, why: input.reason, note: input.details });
        if (!result.error && typeof result.data === "string") {
          const id = result.data;
          after(() => notifyOwner({ type: "report", id }));
        }
        break;
      case "reaction":
        result = await db.rpc("react_to", { kind_name: input.type, item: input.id, reaction: input.emoji });
        break;
      case "post":
        result = await db.rpc("create_post", { kind_name: input.kind, caption_text: input.caption, visibility_name: input.visibility, consent: input.consent, media: input.photos });
        break;
      case "manage-post":
        result = await db.rpc("manage_post", { item: input.id, verb: input.change });
        break;
      case "comment":
        result = await db.rpc("add_comment", { item: input.id, message: input.message });
        break;
      case "story-quote":
        result = await db.rpc("publish_story", { kind_name: "quote", file_id: null, poster_id: null, quote: input.quote,
          style: { background: input.background, font: input.font, attribution: input.attribution }, description: "" });
        break;
      case "story-photo":
        result = await db.rpc("publish_story", { kind_name: "photo", file_id: input.photo, poster_id: null, quote: null, style: null, description: input.alt });
        break;
      case "story-video":
        result = await db.rpc("publish_story", { kind_name: "video", file_id: input.video, poster_id: input.poster, quote: null, style: null, description: input.alt });
        break;
      case "story-view":
        result = await db.rpc("view_story", { item: input.id });
        break;
      case "story-react":
        result = await db.rpc("react_story", { item: input.id, reaction: input.emoji });
        break;
      case "settings":
        result = await db.rpc("edit_profile", { name: input.name, description: input.bio, goal: input.goal, mass: input.mass, show_mass: input.showMass, alerts: input.alerts });
        if (!result.error && input.avatar) result = await db.rpc("set_avatar", { upload_id: input.avatar });
        break;
      case "notifications-read":
        result = await db.rpc("mark_notifications_read");
        break;
    }
    if (result.error) dbFailure(result.error);
    return json({ ok: true, value: result.data });
  } catch (error) { return failure(error); }
}
