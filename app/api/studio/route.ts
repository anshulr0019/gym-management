import { randomBytes } from "node:crypto";
import { encryptJoinCode, joinDigest } from "@/lib/auth/secrets";
import { session } from "@/lib/auth/session";
import { body, dbFailure, failure, HttpError, json } from "@/lib/http";
import { removalReasons, studioInput } from "@/lib/studio/schema";

export async function POST(request: Request) {
  try {
    const actor = await session();
    if (actor?.profile?.role !== "owner" || actor.profile.status !== "active") throw new HttpError(403, "Studio is for the gym owner.");
    const { action, ...input } = await body(request, studioInput);
    let args: Record<string, unknown> = input;
    if (action === "join-regenerate" && "days" in input) {
      const code = randomBytes(5).toString("hex").toUpperCase();
      args = { digest: joinDigest(code), encrypted: encryptJoinCode(code), expires: new Date(Date.now() + input.days * 86_400_000).toISOString() };
    }
    if (action === "lift-remove" && "category" in input) {
      args = { ...input, reason: [removalReasons[input.category], input.reason].filter(Boolean).join(". ").slice(0, 400) };
    }
    let result;
    if (action === "post-feature" || action === "post-unfeature" || action === "post-remove") {
      result = await actor.db.rpc("studio_post", { verb: action, item: args.id, explanation: args.reason ?? null });
    } else if (action === "story-remove" || action === "story-pin") {
      result = await actor.db.rpc("studio_story", { verb: action, item: args.id, explanation: args.reason ?? null });
    } else {
      result = await actor.db.rpc("studio_command", { verb: action, args });
    }
    if (result.error) dbFailure(result.error);
    return json({ ok: true });
  } catch (error) { return failure(error); }
}
