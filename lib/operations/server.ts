import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createHmac } from "node:crypto";
import { session } from "@/lib/auth/session";
import { HttpError, dbFailure } from "@/lib/http";
import type { Data, Role } from "./shared";

export const operationsActor = cache(async () => {
  const actor = await session();
  if (!actor || actor.profile?.status !== "active") return null;
  const { data, error } = await actor.db.rpc("operations_role");
  const role: Role | null = data ?? (error && actor.profile.role === "owner" ? "owner" : null);
  return { ...actor, role };
});

export async function studioActor() {
  const actor = await operationsActor();
  if (!actor) redirect("/sign-in");
  if (!actor.role) redirect("/app");
  return { ...actor, role: actor.role };
}

export async function readOperations(section: string, filters: Data = {}) {
  const actor = await session();
  if (!actor?.profile || actor.profile.status !== "active") throw new HttpError(403, "Sign in with an active KD Fitness account.");
  const { data, error } = await actor.db.rpc("operations_read", { section, filters });
  if (error) opsFailure(error);
  return data;
}

export function opsFailure(error: { code: string; message: string }): never {
  if (["22P02", "22003", "22007", "22008", "23502"].includes(error.code)) throw new HttpError(400, "Check the values in the form.");
  if (error.code === "23P01") throw new HttpError(409, "Those dates overlap an existing membership, freeze, or booking.");
  if (error.code === "23503") throw new HttpError(400, "Check that the selected member, plan, or staff account still exists.");
  if (error.code === "23505") throw new HttpError(409, "This mobile number, payment reference, or record already exists.");
  if (error.code === "42702" || error.code === "42883" || error.code === "42P01") console.error("Operations SQL error", error.code, error.message);
  dbFailure(error);
  throw new HttpError(503, "Studio is temporarily unavailable.");
}

export function auditContext(request: Request, actor: string, id: string, action: string) {
  const ip = request.headers.get("cf-connecting-ip");
  const secret = process.env.OPERATIONS_AUDIT_SIGNING_KEY;
  if (!secret || !ip || !/^[0-9a-f:.]{2,45}$/i.test(ip)) return {};
  const time = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", secret).update(`${actor}|${id}|${action}|${ip}|${time}`).digest("hex");
  return { ip, time, signature };
}
