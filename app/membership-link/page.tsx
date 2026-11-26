import { requirePage } from "@/lib/auth/session";
import { LinkMembership } from "@/components/operations/my-plan";

export const metadata = { title: "Link gym membership", robots: { index: false, follow: false } };
export default async function LinkPage() {
  const { profile } = await requirePage("user");
  return <main className="form-frame stack" id="main-content"><h1>Link membership</h1>
    {profile ? <LinkMembership/> : <p>Complete your account profile first. <a href="/onboarding">Open onboarding</a></p>}</main>;
}
