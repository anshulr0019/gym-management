import { NutritionScreen } from "@/components/training/nutrition-screen";
import { requirePage } from "@/lib/auth/session";

export const metadata = { title: "Nutrition", robots: { index: false, follow: false } };

export default async function NutritionPage() {
  await requirePage("member");
  return <NutritionScreen />;
}
