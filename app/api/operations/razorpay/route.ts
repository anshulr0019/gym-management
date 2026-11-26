import { z } from "zod";
import { body, failure, HttpError, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/server";
import { opsFailure, readOperations } from "@/lib/operations/server";
import { RazorpayProvider, razorpayEnabled } from "@/lib/operations/provider";
import { row, rows } from "@/lib/operations/shared";

async function textBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Missing event.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return raw + decoder.decode();
    size += chunk.value.byteLength;
    if (size > 128_000) { await reader.cancel(); throw new HttpError(413, "Event too large."); }
    raw += decoder.decode(chunk.value, { stream: true });
  }
}

export async function POST(request: Request) {
  try {
    if (!razorpayEnabled()) throw new HttpError(404, "Online checkout is disabled.");
    const db = adminClient();
    if (!db) throw new HttpError(503, "Payment service unavailable.");
    const provider = new RazorpayProvider();
    const signature = request.headers.get("x-razorpay-signature");
    if (signature !== null) {
      const raw = await textBody(request);
      if (!provider.verifyEvent(raw, signature)) throw new HttpError(403, "Invalid event signature.");
      const data = JSON.parse(raw);
      if (data.event !== "payment.captured") return json({ ok: true });
      const eventId = request.headers.get("x-razorpay-event-id");
      const payment = z.object({
        id: z.string().regex(/^pay_[A-Za-z0-9]+$/), order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
        amount: z.number().int().positive(), currency: z.literal("INR"), status: z.literal("captured"), method: z.string().max(30),
      }).safeParse(data.payload?.payment?.entity);
      if (!payment.success || !eventId || eventId.length > 100) throw new HttpError(400, "Invalid captured payment.");
      const { error } = await db.rpc("operations_service", { action: "razorpay.capture", payload: {
        provider_id: payment.data.order_id, payment_ref: payment.data.id, amount_paise: payment.data.amount, event_id: eventId,
        mode: payment.data.method === "upi" ? "upi" : payment.data.method === "netbanking" ? "bank" : payment.data.method === "card" ? "card" : null,
      } });
      if (error) opsFailure(error);
      return json({ ok: true });
    }
    const { id } = await body(request, z.object({ id: z.uuid() }));
    const self = row(await readOperations("self"));
    const invoice = rows(self.invoices).find(item => item.id === id);
    if (!invoice || invoice.voided_at) throw new HttpError(404, "Invoice unavailable.");
    const amount = Number(invoice.due_paise);
    if (amount < 100) throw new HttpError(409, "Use UPI for this balance.");
    const order = await provider.order(id, amount);
    const { error } = await db.rpc("operations_service", { action: "razorpay.order", payload: { id, provider_id: order.id, amount_paise: amount } });
    if (error) opsFailure(error);
    return json(order);
  } catch (error) { return failure(error); }
}
