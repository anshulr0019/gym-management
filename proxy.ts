import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions, supabaseConfig } from "@/lib/supabase/config";

export async function proxy(request: NextRequest) {
  const config = supabaseConfig();
  const path = request.nextUrl.pathname;
  const page = !path.startsWith("/api/");
  let response = NextResponse.next({ request });
  if (config) {
    const db = createServerClient(config.url, config.key, {
      cookieOptions: { ...cookieOptions, secure: request.nextUrl.protocol === "https:" },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (changes) => {
          for (const { name, value } of changes) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of changes) response.cookies.set(name, value, options);
        },
      },
    });
    const { data } = await db.auth.getClaims();
    if (data?.claims?.sub || !page) {
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
  }
  if (!page) return response;
  const redirect = NextResponse.redirect(new URL("/sign-in", request.url));
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}

export const config = { matcher: ["/app/:path*", "/studio/:path*", "/onboarding", "/membership-link", "/suspended", "/api/community/:path*", "/api/studio/:path*", "/api/meal-assistant", "/api/training-sync", "/api/operations", "/api/operations/export", "/api/operations/realtime", "/api/operations/image", "/api/operations/receipt/:path*", "/api/media/:path*"] };
