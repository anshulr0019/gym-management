import "server-only";
import { AwsClient } from "aws4fetch";
import { HttpError } from "@/lib/http";
import { mediaKey } from "./shared";

function r2(key: string) {
  const { R2_ACCOUNT_ID: account, R2_BUCKET_NAME: bucket, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!account || !bucket || !accessKeyId || !secretAccessKey) throw new HttpError(503, "Media storage is being set up.");
  if (!mediaKey.test(key)) throw new HttpError(404, "Media unavailable.");
  return {
    url: new URL(`https://${account}.r2.cloudflarestorage.com/${bucket}/${key}`),
    client: new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 1 }),
  };
}

export async function presignPut(key: string, type: string, bytes: number) {
  const { client, url } = r2(key);
  url.searchParams.set("X-Amz-Expires", "300");
  const signed = await client.sign(url.toString(), {
    method: "PUT", headers: { "Content-Type": type, "Content-Length": String(bytes), "If-None-Match": "*" },
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}

export async function fetchMedia(key: string, method: "GET" | "HEAD", range?: string) {
  const { client, url } = r2(key);
  return client.fetch(url, { method, headers: range ? { Range: range } : undefined, cache: "no-store" });
}

export async function putPrivateImage(key: string, bytes: Uint8Array<ArrayBuffer>) {
  const { client, url } = r2(key);
  const response = await client.fetch(url, {
    method: "PUT", body: bytes, signal: AbortSignal.timeout(12_000),
    headers: { "Content-Type": "image/webp", "If-None-Match": "*", "Cache-Control": "private, no-store" },
  });
  await response.body?.cancel();
  if (!response.ok) throw new HttpError(503, "Could not save this image. Try again.");
}
