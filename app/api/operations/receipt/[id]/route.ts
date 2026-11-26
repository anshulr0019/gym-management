import { z } from "zod";
import { failure, HttpError, privateHeaders } from "@/lib/http";
import { adminClient } from "@/lib/supabase/server";
import { opsFailure, readOperations } from "@/lib/operations/server";
import { checkReceipt } from "@/lib/operations/receipt-link";
import { receiptPdf } from "@/lib/operations/receipt";
import { row, str } from "@/lib/operations/shared";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const id = z.uuid().safeParse((await context.params).id);
    if (!id.success) throw new HttpError(404, "Receipt unavailable.");
    const query = new URL(request.url).searchParams;
    const token = query.get("share");
    let value;
    if (token) {
      if (!checkReceipt(id.data, token)) throw new HttpError(404, "This receipt link has expired.");
      const db = adminClient();
      if (!db) throw new HttpError(503, "Receipt sharing is being set up.");
      const { data, error } = await db.rpc("operations_service", { action: "receipt", payload: { id: id.data } });
      if (error) opsFailure(error);
      value = data;
    } else value = await readOperations("receipt", { id: id.data });
    const receipt = row(value);
    const pdf = await receiptPdf(receipt, query.get("size") === "thermal");
    const name = str(receipt.number).replace(/[^0-9a-z-]/gi, "-");
    return new Response(new Uint8Array(pdf), { headers: { ...privateHeaders, "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}.pdf"`, "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, noarchive" } });
  } catch (error) { return failure(error); }
}
