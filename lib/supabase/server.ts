import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { cookieOptions, supabaseConfig } from "./config";

export async function serverClient() {
  await connection();
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: { ...cookieOptions, secure: process.env.SITE_URL?.startsWith("https:") ?? process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (changes) => {
        try { for (const { name, value, options } of changes) store.set(name, value, options); }
        catch { /* Proxy writes refreshed cookies when a Server Component cannot. */ }
      },
    },
  });
}

export function publicClient(cacheSeconds = 0) {
  const config = supabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, cacheSeconds ? { ...init, next: { revalidate: cacheSeconds } } : { ...init, cache: "no-store" }) },
  });
}

export function adminClient() {
  const config = supabaseConfig();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!config || !secret) return null;
  return createClient(config.url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
