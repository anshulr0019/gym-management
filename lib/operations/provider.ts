import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { HttpError } from "@/lib/http";

export interface PaymentProvider {
  order(invoice: string, amountPaise: number): Promise<{ id: string; amount: number; key: string }>;
  verifyEvent(payload: string, signature: string): boolean;
}
export function razorpayEnabled() {
  return process.env.RAZORPAY_ENABLED === "true" && Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET);
}
export class RazorpayProvider implements PaymentProvider {
  async order(invoice: string, amountPaise: number) {
    const key = process.env.RAZORPAY_KEY_ID!;
    const secret = process.env.RAZORPAY_KEY_SECRET!;
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: invoice, partial_payment: false }),
      signal: AbortSignal.timeout(7000), cache: "no-store",
    });
    if (!response.ok) { await response.body?.cancel(); throw new HttpError(502, "The payment provider could not create an order."); }
    const data = z.object({ id: z.string().regex(/^order_[A-Za-z0-9]+$/), amount: z.number().int(), currency: z.literal("INR") }).safeParse(await response.json());
    if (!data.success || data.data.amount !== amountPaise) throw new HttpError(502, "The payment provider returned an invalid order.");
    return { id: data.data.id, amount: data.data.amount, key };
  }
  verifyEvent(payload: string, signature: string) {
    if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
    const signed = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!).update(payload).digest();
    return timingSafeEqual(signed, Buffer.from(signature, "hex"));
  }
}
