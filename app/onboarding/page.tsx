import Link from "next/link";
import { redirect } from "next/navigation";
import { Onboarding, SignOut } from "@/components/auth/onboarding";
import { Brand } from "@/components/ui/primitives";
import { requirePage } from "@/lib/auth/session";

export const metadata = { title: "Join KD Fitness", robots: { index: false, follow: false } };

export default async function OnboardingPage() {
  const actor = await requirePage("user");
  if (actor.profile && actor.profile.role !== "user") redirect("/app");
  const { data } = await actor.db.from("membership_requests").select("status").eq("user_id", actor.user.id).maybeSingle();
  return <main id="main-content" className="form-frame auth-page stack">
    <Link href="/" className="text-link"><Brand /></Link>
    <Onboarding profile={actor.profile} requested={data?.status === "pending"} />
    {actor.profile && <Link className="button button--ghost" href="/membership-link">Link an existing gym membership</Link>}
    <SignOut />
  </main>;
}
