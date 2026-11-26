import { requirePage } from "@/lib/auth/session";
import { Feed } from "@/components/community/feed";
import { StoryRail } from "@/components/community/stories";
import { MemberTrainingHub } from "@/components/training/dashboard";
import type { FeedItem, Story } from "@/lib/community/types";

export default async function FeedPage() {
  const { db, profile } = await requirePage("member");
  const [feed, stories, comments] = await Promise.all([db.rpc("feed_page"), db.rpc("active_stories"), db.rpc("comments_allowed")]);
  if (feed.error || stories.error) throw new Error("The gym feed is temporarily unavailable.");
  const items = (feed.data ?? []) as unknown as FeedItem[];

  return (
    <div className="stack dashboard-stack">
      <MemberTrainingHub memberName={profile?.display_name ?? "Member"} />
      <section className="stack gym-floor-section" aria-label="Gym floor community">
        <h2>Gym floor</h2>
        <StoryRail initial={(stories.data ?? []) as unknown as Story[]} />
        <Feed key={items.map((item) => item.id).join(":")} initial={items} allowComments={comments.data === true} />
      </section>
    </div>
  );
}
