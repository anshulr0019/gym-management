import { z } from "zod";
import { canonicalOrigin } from "@/lib/supabase/config";
import { serverClient } from "@/lib/supabase/server";
import { receptionPath, receptionToken, signInForReception } from "@/lib/operations/check-in";
import { privateHeaders } from "@/lib/http";

export async function GET(request: Request) {
  const origin = canonicalOrigin(request);
  const query = new URL(request.url).searchParams;
  const code = z.string().min(1).max(200).safeParse(query.get("code"));
  const reception = receptionToken(query.get("reception"));
  const db = await serverClient();
  if (db && code.success) {
    const { error } = await db.auth.exchangeCodeForSession(code.data);
    if (!error) return new Response(null, { status: 303, headers: { ...privateHeaders, Location: new URL(reception ? receptionPath(reception) : "/app", origin).href } });
  }
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: new URL(reception ? signInForReception(reception, true) : "/sign-in?failed=1", origin).href } });
}
