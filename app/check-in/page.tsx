import Link from "next/link";
import { redirect } from "next/navigation";
import { session } from "@/lib/auth/session";
import { receptionToken, signInForReception } from "@/lib/operations/check-in";
import { Brand } from "@/components/ui/primitives";
import { MemberCheckIn } from "@/components/operations/member-check-in";

export const metadata = { title: "Check in", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function CheckIn({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const token = receptionToken((await searchParams).code);
  const actor = token ? await session() : null;
  if (token && !actor) redirect(signInForReception(token));
  return <main className="form-frame auth-page stack" id="main-content">
    <Link href="/"><Brand/></Link>
    <h1>Check in</h1>
    {!token ? <p>Scan the check-in QR at reception.</p> : actor?.profile?.status === "active"
      ? <MemberCheckIn token={token}/>
      : <p>Ask reception to link your membership to your account. <Link className="text-link" href="/membership-link">Open membership linking</Link></p>}
  </main>;
}
