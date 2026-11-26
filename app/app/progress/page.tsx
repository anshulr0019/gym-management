import { ProgressScreen } from "@/components/training/progress-screen";
import { requirePage } from "@/lib/auth/session";

export const metadata = { title: "Progress", robots: { index: false, follow: false } };

export default async function ProgressPage() {
  await requirePage("member");
  return <ProgressScreen />;
}
