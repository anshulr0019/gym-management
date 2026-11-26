import { Leaderboard } from "@/components/community/leaderboard";
import { requirePage } from "@/lib/auth/session";
import { board, filterSchema } from "@/lib/leaderboard/board";

export default async function MemberBoard({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const actor = await requirePage("member");
  const filters = filterSchema.parse(await searchParams);
  return <Leaderboard data={await board(filters, actor)} filters={filters} member />;
}
