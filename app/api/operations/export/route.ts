import Papa from "papaparse";
import { z } from "zod";
import { failure, HttpError, privateHeaders } from "@/lib/http";
import { operationsActor, readOperations } from "@/lib/operations/server";
import { row, rows, type Data } from "@/lib/operations/shared";

export async function GET(request: Request) {
  try {
    const actor = await operationsActor();
    if (!actor?.role || !["owner", "manager"].includes(actor.role)) throw new HttpError(403, "Exports are available to owners and managers.");
    const search = new URL(request.url).searchParams;
    const section = z.enum(["members", "report"]).safeParse(search.get("section"));
    if (!section.success) throw new HttpError(400, "Select an export.");
    let data: Data[];
    if (section.data === "members") {
      data = [];
      const filters = {
        q: search.get("q") ?? undefined, status: search.get("status") ?? undefined, gender: search.get("gender") ?? undefined,
        source: search.get("source") ?? undefined, trainer: search.get("trainer") ?? undefined, plan: search.get("plan") ?? undefined,
        from: search.get("from") ?? undefined, to: search.get("to") ?? undefined,
      };
      for (let offset = 0; offset < 5000; offset += 100) {
        const page = rows(await readOperations("members", { ...filters, limit: 100, offset }));
        data.push(...page.map(item => ({ member_code: item.member_code, full_name: item.full_name, phone: item.phone, status: item.status,
          plan: item.plan_name, source: item.source, starts_on: item.start_on, end_exclusive: item.end_on, due_paise: item.due_paise })));
        if (page.length < 100) break;
      }
    } else {
      const result = row(await readOperations("report", { kind: search.get("kind") ?? "revenue",
        from: search.get("from") ?? undefined, to: search.get("to") ?? undefined }));
      data = Object.entries(result).flatMap(([group, values]) => Array.isArray(values)
        ? rows(values).map(item => ({ group, ...item }))
        : [{ group, ...(values && typeof values === "object" ? row(values) : { value: values }) }]);
    }
    const columns = [...new Set(data.flatMap(item => Object.keys(item)))];
    const csv = columns.length ? Papa.unparse(data, { columns, escapeFormulae: true }) : "";
    return new Response("\uFEFF" + csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="kd-fitness-${section.data}.csv"` } });
  } catch (error) { return failure(error); }
}
