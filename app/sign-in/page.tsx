import Link from "next/link";
import { z } from "zod";
import { Brand } from "@/components/ui/primitives";
import { SignInForm } from "@/components/auth/sign-in";
import { receptionToken } from "@/lib/operations/check-in";
import { supabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Member sign-in", robots: { index: false, follow: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const bounced = z.literal("1").safeParse(query.failed).success;
  const reception = receptionToken(query.reception);
  return <main id="main-content" className="form-frame auth-page">
    <Link href="/" className="text-link"><Brand /></Link>
    <h1>Back to work.</h1>
    <p className="page-copy">{reception ? "Sign in with your linked gym account to check in." : "Sign in with Google or a six-digit email code."}</p>
    <SignInForm ready={Boolean(supabaseConfig())} bounced={bounced} reception={reception} siteKey={process.env.TURNSTILE_SITE_KEY || undefined} />
  </main>;
}
