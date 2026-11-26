import { session } from "@/lib/auth/session";
import { dbFailure, failure, HttpError, privateHeaders } from "@/lib/http";

function csv(value: unknown) {
  const text = String(value ?? "");
  const guarded = /^[\s\ufeff]*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export async function GET() {
  try {
    const actor = await session();
    if (actor?.profile?.role !== "owner" || actor.profile.status !== "active") throw new HttpError(403, "Studio is for the gym owner.");
    const { data, error } = await actor.db.from("leads").select("name,phone,slot,goal,source,status,notes,created_at").order("created_at", { ascending: false }).limit(1000);
    if (error) dbFailure(error);
    const audit = await actor.db.rpc("studio_command", { verb: "lead-export", args: {} });
    if (audit.error) dbFailure(audit.error);
    const fields = ["name", "phone", "slot", "goal", "source", "status", "notes", "created_at"] as const;
    const output = [fields.join(","), ...(data ?? []).map((lead) => fields.map((field) => csv(lead[field])).join(","))].join("\r\n");
    return new Response(output, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="kd-fitness-leads.csv"' } });
  } catch (error) { return failure(error); }
}
