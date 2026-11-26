import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar, Badge, ButtonLink, Card } from "@/components/ui/primitives";
import { FeedCard } from "@/components/community/feed";
import { Report } from "@/components/community/report";
import { StoryRail } from "@/components/community/stories";
import { requirePage } from "@/lib/auth/session";
import { handleSchema } from "@/lib/auth/schemas";
import type { MemberProfile, Story } from "@/lib/community/types";
import { epley } from "@/lib/leaderboard/math";
import { mediaUrl } from "@/lib/media/shared";

export default async function MemberProfilePage({ params }: { params: Promise<{ handle: string }> }) {
  const candidate = handleSchema.safeParse((await params).handle);
  if (!candidate.success) notFound();
  const { db } = await requirePage("member");
  const { data, error } = await db.rpc("member_profile", { candidate: candidate.data });
  if (error) throw new Error("The member profile is temporarily unavailable.");
  if (!data) notFound();
  const member = data as unknown as MemberProfile;
  const { data: stories } = await db.rpc("active_stories", { author: member.id });
  return <div className="stack">
    <div className="row between"><Avatar name={member.name} src={member.avatar ? mediaUrl(member.avatar) : null} ring={(stories as unknown as Story[] | null)?.length ? "unseen" : undefined}/>{member.role === "owner" && <Badge type="owner" />}</div>
    <h1>{member.name}</h1><p className="muted">@{member.handle} · Member since {new Date(member.since).toLocaleDateString("en-IN", { year: "numeric", month: "short", timeZone: "Asia/Kolkata" })}</p>
    {member.bio && <p>{member.bio}</p>}{member.goal && <p>Training goal · {member.goal}</p>}{member.bodyweight && <p>Bodyweight · {member.bodyweight} kg</p>}
    {member.mine ? <ButtonLink href="/app/settings" variant="ghost">Edit profile</ButtonLink> : <Report type="profile" id={member.id} />}
    <StoryRail initial={(stories ?? []) as unknown as Story[]} create={false}/>
    <h2 className="subhead">Verified PRs</h2>
    {!member.prs.length && <p className="muted">No verified personal records yet.</p>}
    {member.prs.map((lift) => <Card key={lift.name}><div className="row between"><p>{lift.name}</p><strong>{lift.weight} kg · #{lift.rank}</strong></div></Card>)}
    {!!member.sets.length && <h2 className="subhead">{member.mine ? "Lift log" : "Training sets"}</h2>}
    {member.sets.map((set) => <Card key={set.id} className="stack">
      <div className="row between"><strong>{set.name} · {set.weight} kg × {set.reps}</strong>{set.status === "verified" ? <Badge type="verified"/> : set.status === "unverified" ? <Badge type="unverified"/> : <span>{set.status.replace("_"," ")}</span>}</div>
      {set.reps > 1 && <p className="muted">Estimated 1RM · {epley(set.weight, set.reps).toFixed(1)} kg</p>}
      {set.reason && <p>{set.reason}</p>}
      {member.mine && set.status === "needs_proof" && <ButtonLink variant="ghost" href={`/app/create?mode=lift&replace=${set.id}`}>Re-upload proof</ButtonLink>}
    </Card>)}
    <h2 className="subhead">Progress posts</h2>
    {!member.posts.length && <p className="muted">No progress posts yet.</p>}
    <div className="profile-photo-grid">{member.posts.map((post) => post.photos[0] && <Link key={post.id} href={`#post-${post.id}`}>
      <img loading="lazy" src={mediaUrl(post.photos[0].key)} alt={post.photos[0].alt} width={post.photos[0].width} height={post.photos[0].height}/></Link>)}</div>
    {member.posts.map((post) => <div key={post.id} id={`post-${post.id}`}><FeedCard item={post}/></div>)}
  </div>;
}
