import { redirect } from "next/navigation";
import { SignOut } from "@/components/auth/onboarding";
import { DeleteAccount } from "@/components/community/settings-form";
import { session } from "@/lib/auth/session";

export const metadata = { title: "Account suspended", robots: { index: false, follow: false } };

export default async function SuspendedPage() {
  const actor = await session();
  if (!actor) redirect("/sign-in");
  if (actor.profile?.status !== "banned") redirect("/app");
  return <main id="main-content" className="form-frame stack"><h1>Your account is suspended.</h1><p>Contact reception if you need to speak with the gym owner.</p><SignOut /><DeleteAccount /></main>;
}
