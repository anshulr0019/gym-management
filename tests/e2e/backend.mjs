// Local Supabase HTTP fixture. Production app code never imports this module.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { operationsFixture } from "./operations-backend.mjs";

const host = "127.0.0.1";
const liftType = { id: "4e707617-0363-4bdc-84fe-54eca156cc3d", slug: "deadlift", name: "Deadlift", frozen: false, is_active: true };
const ownerId = "581f5e55-6b21-44b6-8b3d-3b0cd73e7125";
const memberId = "09b79e92-9c45-4c17-914e-2050c0c31a1f";
const frontDeskId = "09b79e92-9c45-4c17-914e-2050c0c31a2f";
const users = new Map();
const tokens = new Map();
const profiles = new Map();
const lifts = [];
const notifications = [];
const stories = [];
const issued = new Set();
const authorizations = new Map();
const journals = new Map();

function user(email, id = randomUUID()) {
  if (!users.has(email)) users.set(email, { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  return users.get(email);
}

function profile(id, fields) {
  return { id, display_name: fields.name, handle: fields.candidate, division: fields.division_name ?? "men", bodyweight_kg: fields.weight ?? 74,
    role: fields.role ?? "user", status: "active", show_bodyweight: false, notifications_enabled: true, avatar_key: null, bio: "", created_at: new Date().toISOString() };
}
user("owner@kd.example", ownerId);
user("member@kd.example", memberId);
profiles.set(ownerId, profile(ownerId, { name: "Fixture Owner", candidate: "fixture_owner", role: "owner" }));
profiles.set(memberId, profile(memberId, { name: "Fixture Member", candidate: "fixture_member", role: "member" }));

user("desk@kd.example", frontDeskId);
profiles.set(frontDeskId, profile(frontDeskId, { name: "Fixture Reception", candidate: "fixture_reception", role: "member" }));
const operations = await operationsFixture(profiles, users);

function issue(actor) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const data = `${encode({ typ: "JWT", alg: "HS256" })}.${encode({ aud: "authenticated", role: "authenticated", iss: "http://127.0.0.1:54395/auth/v1", sub: actor.id, exp: now + 3600, iat: now })}`;
  const token = `${data}.${createHmac("sha256", "isolated-fixture-only").update(data).digest("base64url")}`;
  tokens.set(token, actor);
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: randomUUID(), user: actor };
}

function json(response, data, status = 200, options = {}) {
  const body = data === null && status === 204 ? "" : JSON.stringify(data);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), ...options });
  response.end(body);
}

async function read(request) {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

function rank(args, actor) {
  const verifiedOnly = !actor || args.verified_only;
  const entries = lifts.filter((lift) => verifiedOnly ? lift.status === "verified" : ["verified", "unverified"].includes(lift.status));
  return entries.sort((a, b) => b.weight_kg - a.weight_kg).map((lift, index) => {
    const awaiting = index < 3 && lift.status !== "verified";
    const athlete = profiles.get(lift.user_id);
    return {
      rank: index + 1, handle: awaiting ? null : athlete.handle, display_name: awaiting ? null : athlete.display_name,
      weight_kg: awaiting ? null : lift.weight_kg, points: null, verified: lift.status === "verified", awaiting,
      lift_id: actor && !awaiting ? lift.id : null, poster_key: actor && !awaiting ? lift.poster_key : null, video_key: actor && !awaiting ? lift.video_key : null,
      bodyweight_kg: null,
    };
  });
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${host}`);
    const path = url.pathname;
    const actor = tokens.get(request.headers.authorization?.replace(/^Bearer /, ""));
    const person = actor && profiles.get(actor.id);
    if (path === "/health") return json(response, { ok: true });
    if (path === "/auth/v1/authorize" && url.searchParams.get("provider") === "google") {
      const callback = new URL(url.searchParams.get("redirect_to"));
      if (callback.origin !== "http://127.0.0.1:3111" || callback.pathname !== "/auth/callback") {
        return json(response, { error: "Unknown callback" }, 400);
      }
      const code = randomUUID();
      authorizations.set(code, url.searchParams.get("code_challenge"));
      callback.searchParams.set("code", code);
      response.writeHead(303, { Location: callback.href });
      return response.end();
    }
    if (path === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const { auth_code, code_verifier } = await read(request);
      const challenge = authorizations.get(auth_code);
      if (!challenge || typeof code_verifier !== "string" || createHash("sha256").update(code_verifier).digest("base64url") !== challenge) {
        return json(response, { code: "bad_code_verifier", msg: "Invalid authorization" }, 401);
      }
      authorizations.delete(auth_code);
      return json(response, issue(user("member@kd.example")));
    }
    if (path === "/auth/v1/otp") {
      const input = await read(request);
      issued.add(input.email);
      return json(response, {});
    }
    if (path === "/auth/v1/verify") {
      const input = await read(request);
      if (input.token !== "654321" || !issued.has(input.email)) return json(response, { code: "otp_expired", msg: "Invalid token" }, 403);
      issued.delete(input.email);
      return json(response, issue(user(input.email)));
    }
    if (path === "/auth/v1/user") return actor ? json(response, actor) : json(response, { code: "bad_jwt", msg: "Session required" }, 401);
    if (path === "/auth/v1/logout") return json(response, null, 204);
    if (path === "/rest/v1/profiles") return json(response, person ? [person] : []);
    if (path === "/rest/v1/lift_types") return json(response, [liftType]);
    if (path === "/rest/v1/lifts") return json(response, lifts);
    if (path === "/rest/v1/weight_classes" || path === "/rest/v1/reports" || path === "/rest/v1/membership_requests" || path === "/rest/v1/site_settings" || path === "/rest/v1/posts") {
      return json(response, [], 200, { "Content-Range": "*/0" });
    }
    if (path === "/rest/v1/notifications") {
      const items = notifications.filter((item) => item.user_id === actor?.id);
      return json(response, items, 200, { "Content-Range": `*/${items.length}` });
    }
    if (path.startsWith("/rest/v1/rpc/")) {
      const args = await read(request);
      const name = path.split("/").at(-1);
      if (operations && (name.startsWith("operations_") || name.endsWith("_training_journal"))) {
        const result = await operations(name, args, actor, request.headers.apikey === "test-service-key");
        if (result) return json(response, result.data, result.status);
      }
      if (name === "read_training_journal" || name === "write_training_journal") {
        if (!person || person.status !== "active" || !["member", "owner"].includes(person.role)) return json(response, { code: "42501" }, 403);
        const journal = journals.get(actor.id) ?? { version: 0, snapshot: null, savedAt: null };
        if (name === "read_training_journal") return json(response, journal);
        if (args.expected_version !== journal.version) return json(response, { code: "P0409", message: "Another device just synced. Try again." }, 409);
        const next = { version: journal.version + 1, snapshot: args.journal_snapshot, savedAt: new Date().toISOString() };
        journals.set(actor.id, next);
        return json(response, { ...next, snapshot: null });
      }
      if (name === "operations_role") return json(response, person?.role === "owner" ? "owner" : null);
      if (name === "handle_available") return json(response, ![...profiles.values()].some(({ handle }) => handle === args.candidate));
      if (name === "complete_profile") {
        profiles.set(actor.id, profile(actor.id, args));
        return json(response, null);
      }
      if (name === "join_gym") {
        const digest = createHmac("sha256", "test-only-join-code-pepper-not-production").update("join:KDTEST1").digest("hex");
        if (args.candidate_digest !== digest) return json(response, "invalid");
        person.role = "member";
        return json(response, "joined");
      }
      if (name === "comments_allowed") return json(response, false);
      if (name === "feed_page" || name === "recent_verified_lifts") return json(response, []);
      if (name === "storefront_metrics") return json(response, [{ members: profiles.size, kilos: 0 }]);
      if (name === "active_stories") return json(response, stories.map((item) => ({ ...item, mine: item.user_id === actor?.id })));
      if (name === "publish_story") {
        const id = randomUUID();
        const now = Date.now();
        stories.push({ id, user_id: actor.id, kind: "quote", quote: args.quote, style: args.style, pinned: false,
          author: { name: person.display_name, handle: person.handle, avatar: null }, seen: false,
          created_at: new Date(now).toISOString(), expires_at: new Date(now+86_400_000).toISOString() });
        return json(response, id);
      }
      if (name === "view_story") return json(response, null);
      if (name === "submit_lift") {
        const id = randomUUID();
        lifts.push({ id, user_id: actor.id, weight_kg: args.weight, reps: args.repetitions, performed_on: args.performed, note: args.remarks,
          alt: args.description, status: "unverified", poster_key: `media/${args.poster}`, video_key: `media/${args.video}`, created_at: new Date().toISOString() });
        return json(response, { id, pr: true });
      }
      if (name === "leaderboard") return json(response, rank(args, actor));
      if (name === "studio_command" && person?.role === "owner") {
        const lift = lifts.find((entry) => entry.id === args.args.id);
        if (!lift) return json(response, { code: "P0002", message: "Not found" }, 404);
        lift.status = args.verb === "lift-verify" ? "verified" : "removed";
        lift.removed_reason = args.args.reason;
        notifications.push({ id: randomUUID(), user_id: lift.user_id, type: `lift_${lift.status}`, payload: { reason: lift.removed_reason }, read_at: null, created_at: new Date().toISOString() });
        return json(response, lift.id);
      }
    }
    return json(response, { code: "P0002", message: "Fixture route absent" }, 404);
  } catch {
    return json(response, { code: "XX000", message: "Fixture error" }, 500);
  }
}).listen(54395, host);
