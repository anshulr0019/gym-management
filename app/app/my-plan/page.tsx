import { readOperations } from "@/lib/operations/server";
import { row } from "@/lib/operations/shared";
import { razorpayEnabled } from "@/lib/operations/provider";
import { MyPlan } from "@/components/operations/my-plan";

export const metadata = { title: "My plan", robots: { index: false, follow: false } };

export default async function MyPlanPage() {
  let plan, health;
  try { [plan, health] = await Promise.all([readOperations("self"), readOperations("self_health")]); }
  catch { return <><h1>My plan</h1><p className="notice">Membership details are temporarily unavailable. Ask reception if you need help.</p></>; }
  return <MyPlan plan={row(plan)} health={row(health)} onlineCheckout={razorpayEnabled()}/>;
}
