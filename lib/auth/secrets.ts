import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { HttpError } from "@/lib/http";

export function pepper(name: "JOIN_CODE_PEPPER" | "RATE_LIMIT_PEPPER") {
  const value = process.env[name];
  if (!value || value.length < 24) throw new HttpError(503, "This service is temporarily unavailable.");
  return value;
}

export function joinDigest(code: string) {
  return createHmac("sha256", pepper("JOIN_CODE_PEPPER")).update(`join:${code.toUpperCase()}`).digest("hex");
}

export function encryptJoinCode(code: string) {
  const key = createHash("sha256").update(`display:${pepper("JOIN_CODE_PEPPER")}`).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const block = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), block]).toString("base64url");
}

export function decryptJoinCode(sealed: string) {
  const block = Buffer.from(sealed, "base64url");
  const key = createHash("sha256").update(`display:${pepper("JOIN_CODE_PEPPER")}`).digest();
  const cipher = createDecipheriv("aes-256-gcm", key, block.subarray(0, 12));
  cipher.setAuthTag(block.subarray(12, 28));
  return Buffer.concat([cipher.update(block.subarray(28)), cipher.final()]).toString("utf8");
}
