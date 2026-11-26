"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { operationsAction } from "./client";
import { str, type Data } from "@/lib/operations/shared";

export function MemberCheckIn({ token }: { token: string }) {
  const [result, setResult] = useState<Data>();
  const [attempt, setAttempt] = useState(0);
  const id = useRef<ReturnType<typeof crypto.randomUUID> | undefined>(undefined);
  useEffect(() => {
    id.current ??= crypto.randomUUID();
    let active = true;
    operationsAction("self.reception", { token }, id.current).then(result => {
      if (active) setResult(result);
    }).catch(error => {
      if (active) setResult({ state: "error", message: error instanceof Error ? error.message : "Check-in is temporarily unavailable." });
    });
    return () => { active = false; };
  }, [token, attempt]);
  if (!result) return <p role="status">Checking your membership…</p>;
  return <div className={`card stack member-arrival member-arrival-${str(result.state)}`} role="status">
    <strong>{str(result.message)}</strong>
    {result.state === "unlinked" && <Link href="/membership-link" className="text-link">Link my membership</Link>}
    {result.state === "error" && <button className="button button--ghost" onClick={() => { setResult(undefined); setAttempt(count => count + 1); }}>Retry</button>}
    <Link href="/app/my-plan" className="text-link">My plan</Link>
  </div>;
}
