export function supabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export const cookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/" };

export function canonicalOrigin(request: Request) {
  return process.env.SITE_URL ? new URL(process.env.SITE_URL).origin : new URL(request.url).origin;
}
