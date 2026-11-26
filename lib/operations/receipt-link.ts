import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "@/lib/http";

function digest(id: string, expiry: string) {
  const key = process.env.RECEIPT_LINK_SIGNING_KEY;
  if (!key || key.length < 32) throw new HttpError(503, "Receipt sharing is being set up.");
  return createHmac("sha256", key).update(`receipt-v1:${id}:${expiry}`).digest("hex");
}
export function signReceipt(id: string) {
  const expiry = String(Math.floor(Date.now() / 1000) + 3 * 86400);
  return `${expiry}.${digest(id, expiry)}`;
}
export function checkReceipt(id: string, token: string) {
  if (!/^\d{10}\.[a-f0-9]{64}$/.test(token)) return false;
  const [expiry, signature] = token.split(".");
  if (Number(expiry) < Date.now() / 1000) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(digest(id, expiry), "hex"));
}
