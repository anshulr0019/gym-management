import { redirect } from "next/navigation";
import { OperationsPage } from "@/components/operations/page";
import { studioActor } from "@/lib/operations/server";

export default async function StudioDashboard() {
  const { role } = await studioActor();
  if (role === "trainer") redirect("/studio/pt");
  return <OperationsPage section="today" role={role} query={{}} />;
}
