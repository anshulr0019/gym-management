import { Suspense } from "react";
import { Skeleton } from "@/components/ui/primitives";
import { WorkoutsHub } from "@/components/training/dashboard";
import { requirePage } from "@/lib/auth/session";

export const metadata = { title: "Workouts", robots: { index: false, follow: false } };

export default async function WorkoutsPage() {
  await requirePage("member");
  return (
    <Suspense fallback={<Skeleton label="Loading workouts" />}>
      <WorkoutsHub />
    </Suspense>
  );
}
