import Link from "next/link";
import { Trophy } from "lucide-react";
import type { z } from "zod";
import { Badge, EmptyState } from "@/components/ui/primitives";
import type { board, filterSchema } from "@/lib/leaderboard/board";
import { mediaUrl } from "@/lib/media/shared";
import { Report } from "./report";
import { BoardFilters } from "./board-filters";
import { BoardRefresh } from "./board-refresh";
import { supabaseConfig } from "@/lib/supabase/config";

export function Leaderboard({ data, filters, member }: { data: Awaited<ReturnType<typeof board>>; filters: z.infer<typeof filterSchema>; member: boolean }) {
  const config = supabaseConfig();
  return <>
    <BoardRefresh url={config?.url} keyValue={config?.key} />
    <p className="eyebrow"><Trophy size={16} /> Strength standards</p>
    <h1>Leaderboard</h1>
    <p className="page-copy">{member ? "True singles only. The podium is earned after verification." : "Verified lifts from the KD Fitness floor."}</p>
    <BoardFilters filters={filters} types={data.types} weights={data.weights} member={member} />
    {!data.rows.length ? <EmptyState title="The board is open"><p>{member ? "Be the first to log a lift for this board." : "Verified lifts will appear here."}</p></EmptyState> :
      <ol className="board-results">{data.rows.map((entry) => <li key={entry.rank} className={`card board-lift ${entry.awaiting ? "board-lift--awaiting" : ""}`}>
        <div className="row board-entry"><strong className="board-rank">{entry.rank}</strong>
          <div className="board-name">{entry.awaiting ? "Awaiting verification" : <>
            <strong>{entry.display_name}</strong>
            {member && entry.handle && <Link href={`/app/u/${entry.handle}`} className="text-link">@{entry.handle}</Link>}
          </>}</div>
          {entry.weight_kg !== null && <strong className="board-weight">{entry.weight_kg} kg{entry.points !== null && <small>{entry.points} DOTS</small>}</strong>}
          {!entry.awaiting && <Badge type={entry.verified ? "verified" : "unverified"} />}
        </div>
        {member && entry.bodyweight_kg !== null && <p className="muted">Bodyweight on lift day {entry.bodyweight_kg} kg</p>}
        {member && entry.video_key && <details><summary>Watch proof</summary><video controls playsInline preload="none" poster={entry.poster_key ? mediaUrl(entry.poster_key) : undefined} src={mediaUrl(entry.video_key)} aria-label={`Lift proof for ${entry.display_name}`} /></details>}
        {member && entry.lift_id && <Report type="lift" id={entry.lift_id} />}
      </li>)}</ol>}
  </>;
}
