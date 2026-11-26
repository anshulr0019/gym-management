import { publicMetadata } from "@/lib/site-settings/seo";
import { Leaderboard } from "@/components/community/leaderboard";
import { board, filterSchema } from "@/lib/leaderboard/board";

export const metadata = publicMetadata("Gym leaderboard", "/leaderboard", "Verified KD Fitness lifts, ranked by division, weight class and period.");

export default async function PublicBoard({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const filters = filterSchema.parse(await searchParams);
  return <main id="main-content" className="member-frame public-form"><Leaderboard data={await board(filters)} filters={filters} member={false} /></main>;
}
