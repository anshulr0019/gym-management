import { z } from "zod";
import { after } from "next/server";
import { session } from "@/lib/auth/session";
import { body, failure, HttpError, json } from "@/lib/http";
import { auditContext, opsFailure, readOperations } from "@/lib/operations/server";
import { notifyOwner } from "@/lib/notifications/owner";
import { upiLink, row, str } from "@/lib/operations/shared";
import { canonicalOrigin } from "@/lib/supabase/config";
import { signReceipt } from "@/lib/operations/receipt-link";

const input = z.object({ action: z.string().regex(/^[a-z_]+\.[a-z_]+$/).max(50), requestId: z.uuid(), payload: z.record(z.string(), z.unknown()).default({}) });
const reads = new Set(["members", "quote", "today", "followups", "self", "receipt", "attendance", "report", "register_phone", "register_entries", "reception_search", "reception_events"]);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const section = searchParams.get("section") ?? "";
    if (!reads.has(section)) throw new HttpError(404, "Section unavailable.");
    let filters: unknown;
    try { filters = JSON.parse(searchParams.get("filters") ?? "{}"); }
    catch { throw new HttpError(400, "Invalid filters."); }
    return json(await readOperations(section, z.record(z.string(), z.unknown()).parse(filters)));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const { action, requestId, payload } = await body(request, input);
    const actor = await session();
    if (!actor?.profile || actor.profile.status !== "active") throw new HttpError(403, "Sign in with an active KD Fitness account.");
    if (action === "reception.qr") {
      const { data, error } = await actor.db.rpc("operations_reception_qr");
      if (error) opsFailure(error);
      return json(data);
    }
    if (action === "self.qr") {
      const { data, error } = await actor.db.rpc("operations_member_qr");
      if (error) opsFailure(error);
      return json(data);
    }
    if (action === "receipt.share") {
      const id = z.uuid().safeParse(payload.id);
      if (!id.success) throw new HttpError(400, "Select a receipt.");
      await readOperations("receipt", { id: id.data });
      return json({ url: new URL(`/api/operations/receipt/${id.data}?share=${signReceipt(id.data)}`, canonicalOrigin(request)).href });
    }
    const { data, error } = await actor.db.rpc("operations_write_attested", {
      action, payload, request_id: requestId, context: auditContext(request, actor.user.id, requestId, action),
    });
    if (error) opsFailure(error);
    if (action === "cash.close") after(() => notifyOwner({ type: "cash", id: `${str(row(data).id)}-${str(row(data).submitted_at)}` }));
    if (action === "self.pay") {
      const self = row(await readOperations("self"));
      const result = row(data);
      return json({ ...result, link: upiLink(str(self.upi), str(self.gym), Number(result.amount_paise), str(result.number)) });
    }
    return json(data);
  } catch (error) { return failure(error); }
}
