import { StoryRail } from "@/components/community/stories";
import { ButtonLink, EmptyState } from "@/components/ui/primitives";
import { requirePage } from "@/lib/auth/session";
import type { Story } from "@/lib/community/types";

export default async function Stories() {
  const { db } = await requirePage("member");
  const { data, error } = await db.rpc("active_stories");
  if (error) throw new Error("Stories are temporarily unavailable.");
  const stories = (data ?? []) as unknown as Story[];
  return <div className="stack"><p className="eyebrow">24 hours</p><h1>Stories & quotes</h1>
    <StoryRail initial={stories} />
    {!stories.length && <EmptyState title="Nothing on the story rack yet"><p>Share a moment from training or a quote worth keeping for today.</p></EmptyState>}
    <ButtonLink href="/app/create?mode=story">Post a story</ButtonLink>
  </div>;
}
