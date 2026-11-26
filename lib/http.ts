import { z } from "zod";
import { canonicalOrigin } from "./supabase/config";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const privateHeaders = { "Cache-Control": "private, no-store" };

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: privateHeaders });
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== canonicalOrigin(request)) throw new HttpError(403, "Open this form from KD Fitness and try again.");
}

export async function body<T extends z.ZodType>(request: Request, schema: T, maxBytes = 24_000): Promise<z.infer<T>> {
  sameOrigin(request);
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Missing request.");
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    bytes += next.value.length;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "This request is too large.");
    }
    text += decoder.decode(next.value, { stream: true });
  }
  let data: unknown;
  try { data = JSON.parse(text + decoder.decode()); }
  catch { throw new HttpError(400, "Invalid request."); }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the form and try again.");
  return parsed.data;
}

export function failure(error: unknown) {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  console.error("KD Fitness request failed", error instanceof Error ? error.name : "unknown");
  return json({ error: "Something went wrong. Try again." }, 500);
}

export function dbFailure(error: { code: string; message: string }) {
  if (error.code === "42501") throw new HttpError(403, "You do not have permission to do that.");
  if (error.code === "23505") throw new HttpError(409, "That item already exists.");
  if (error.code === "22023" || error.code === "23514") throw new HttpError(400, "Check the information and try again.");
  if (error.code === "P0002") throw new HttpError(404, "That item is no longer available.");
  if (error.code === "P0429") throw new HttpError(429, error.message);
  if (error.code === "P0409") throw new HttpError(409, error.message);
  throw new HttpError(503, "This service is temporarily unavailable.");
}
