import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { Card, EmptyState, Pill } from "@/components/ui/primitives";
import { NotificationControls } from "@/components/community/notification-controls";

const descriptions: Record<string, string> = {
  lift_verified: "Your lift was verified",
  lift_removed: "Your lift was removed",
  lift_needs_proof: "Upload better lift proof",
  lift_unverified: "Your lift was restored",
  rank_beaten: "Someone beat your place on the board",
  reaction: "Someone reacted to your training",
  story_reaction: "Someone reacted to your story",
  membership_approved: "Your KD Fitness membership was approved",
  announcement: "Message from the gym owner",
  post_removed: "Your progress post was removed",
  story_removed: "Your story was removed",
};

export default async function Notifications() {
  const { db, user } = await requirePage("member");
  const { data } = await db.from("notifications").select("id,type,payload,created_at,read_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
  return <div className="stack"><h1>Notifications</h1>
    {!!data?.some((item) => !item.read_at) && <NotificationControls />}
    {!data?.length && <EmptyState title="You’re all caught up"><p>Gym announcements, lift updates and reactions will appear here.</p></EmptyState>}
    {data?.map((item) => <Card key={item.id} className={`stack ${item.type === "lift_verified" ? "celebration" : ""}`}>
      <div className="row between"><strong>{descriptions[item.type] ?? "Community update"}</strong>{!item.read_at && <Pill tone="accent">New</Pill>}</div>
      {typeof item.payload?.reason === "string" && <p>{item.payload.reason}</p>}
      {typeof item.payload?.message === "string" && <p>{item.payload.message}</p>}
      {item.type === "lift_needs_proof" && typeof item.payload?.id === "string" && <Link className="text-link" href={`/app/create?mode=lift&replace=${item.payload.id}`}>Re-upload proof</Link>}
      <small>{new Date(item.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</small>
    </Card>)}
  </div>;
}
