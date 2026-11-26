"use client";

import { Filter } from "lucide-react";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { z } from "zod";
import type { filterSchema, LiftType, WeightClass } from "@/lib/leaderboard/board";
import { BottomSheet, SegmentedControl } from "@/components/ui/controls";
import { Button } from "@/components/ui/primitives";

type Filters = z.infer<typeof filterSchema>;
const divisions = ["Men", "Women", "Open"] as const;

export function BoardFilters({ filters, types, weights, member }: { filters: Filters; types: LiftType[]; weights: WeightClass[]; member: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const division = divisions.find((name) => name.toLowerCase() === filters.division) ?? "Men";
  function navigate(next: Record<string, string>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, ...next })) {
      if (value) params.set(key, value);
    }
    if (params.get("division") === "open") params.set("mode", "absolute");
    router.replace(`${path}?${params}`, { scroll: false });
  }
  return <div className="board-filter-summary stack">
    <div className="row between">
      <SegmentedControl label="Leaderboard division" options={divisions} value={division} change={(next) => navigate({ division: next.toLowerCase() })} />
      <Button variant="ghost" type="button" onClick={() => setOpen(true)}><Filter size={17} /> Filters</Button>
    </div>
    <p className="muted">{types.find((type) => type.slug === filters.lift)?.name ?? "Deadlift"} · {
      filters.period === "month" ? "This month" : filters.period === "year" ? "This year" : "All time"
    }{filters.weight && ` · ${weights.find((weight) => weight.id === filters.weight)?.label ?? "All classes"}`}</p>
    <BottomSheet title="Leaderboard filters" open={open} close={() => setOpen(false)}>
      <form className="board-filters" key={JSON.stringify(filters)} onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
        navigate(values);
        setOpen(false);
      }}>
        <label className="field">Lift<select name="lift" defaultValue={filters.lift}>{types.map((type) => <option key={type.slug} value={type.slug}>{type.name}</option>)}</select></label>
        <label className="field">Period<select name="period" defaultValue={filters.period}><option value="all">All time</option><option value="year">This year</option><option value="month">This month</option></select></label>
        <label className="field">Weight class<select name="weight" defaultValue={filters.weight ?? ""}><option value="">All classes</option>{weights.map((weight) => <option key={weight.id} value={weight.id}>{weight.label}</option>)}</select></label>
        {member && filters.division !== "open" && <label className="field">Ranking<select name="mode" defaultValue={filters.mode}><option value="absolute">Absolute (kg)</option><option value="relative">Relative (DOTS)</option></select></label>}
        {member && <label className="field">Verification<select name="verified" defaultValue={filters.verified}><option value="no">All valid lifts</option><option value="yes">Verified only</option></select></label>}
        <Button>Apply filters</Button>
      </form>
    </BottomSheet>
  </div>;
}
