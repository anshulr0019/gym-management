"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Eye, Pause, Play, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Badge, IconButton } from "@/components/ui/primitives";
import { BottomSheet, Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";
import type { Story } from "@/lib/community/types";
import { mediaUrl } from "@/lib/media/shared";
import { QuoteCard } from "./quote-card";
import { Report } from "./report";

type Viewer = { name: string; handle: string; viewed_at: string };

export function StoryRail({ initial, create = true }: { initial: Story[]; create?: boolean }) {
  const [items, setItems] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [activeId, setId] = useState<string | null>(null);
  const [seen, setSeen] = useState<Set<string>>(() => new Set(initial.filter((story) => story.seen).map((story) => story.id)));
  const stories = items.filter((story) => Date.parse(story.expires_at) > now);
  const active = stories.find((story) => story.id === activeId);
  const groups = new Map<string, Story[]>();
  for (const story of stories) {
    const groupKey = story.pinned ? `pinned-${story.id}` : story.author.handle;
    const group = groups.get(groupKey) ?? [];
    group.push(story);
    groups.set(groupKey, group);
  }

  useEffect(() => {
    function update() { setNow(Date.now()); }
    const soonest = Math.min(...items.map((item) => Date.parse(item.expires_at)).filter((expiry) => expiry > now));
    const timer = Number.isFinite(soonest) ? setTimeout(update, Math.min(2_147_000_000, Math.max(1, soonest-Date.now()))) : undefined;
    document.addEventListener("visibilitychange", update);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, [items, now]);

  useEffect(() => {
    if (!create) return;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/community?type=stories", { cache: "no-store" });
        if (!response.ok) return;
        const updated: Story[] = (await response.json()).items;
        setItems(updated);
        setSeen((previous) => new Set([...previous, ...updated.filter((story) => story.seen).map((story) => story.id)]));
        setNow(Date.now());
      } catch { /* Current stories still expire on the local deadline. */ }
    };
    const id = setInterval(() => void refresh(), 30_000);
    return () => clearInterval(id);
  }, [create]);

  const viewed = useCallback((id: string) => {
    setSeen((old) => new Set(old).add(id));
    void post("/api/community", { action: "story-view", id }).catch(() => undefined);
  }, []);

  return <>
    {!!groups.size || create ? <div className="story-rail" role="region" aria-label="Active stories" tabIndex={0}>
      {create && <Link className="story-ring" href="/app/create?mode=story"><span className="avatar avatar--unseen"><Plus size={22} /></span><span>Your story</span></Link>}
      {[...groups].map(([key, group]) => {
        const first = group.find((story) => !seen.has(story.id)) ?? group[0];
        return <button className="story-ring" key={key} type="button" onClick={() => setId(first.id)}>
          <Avatar name={first.author.name} src={first.author.avatar ? mediaUrl(first.author.avatar) : null} ring={group.some((story) => !seen.has(story.id)) ? "unseen" : "seen"}/>
          <span>{first.pinned ? "Daily quote" : first.mine ? "Your stories" : first.author.name}</span>
        </button>;
      })}
    </div> : null}
    {active && <StoryViewer key={active.id} stories={stories} story={active} open={setId} seen={viewed} />}
  </>;
}

function StoryViewer({ stories, story, open, seen }: { stories: Story[]; story: Story; open: (id: string | null) => void; seen: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const elapsed = useRef(0);
  const gesture = useRef<{ y: number; time: number; x: number } | null>(null);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [viewersShown, setViewersShown] = useState(false);
  const [viewers, setViewers] = useState<Viewer[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [duration, setDuration] = useState(5000);
  const sequence = stories.filter((item) => item.author.handle === story.author.handle && !item.pinned);
  const index = stories.findIndex((item) => item.id === story.id);
  const nextId = stories[index + 1]?.id;
  const previousId = stories[index - 1]?.id;

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    elapsed.current = 0;
    if (bar.current) bar.current.style.transform = "scaleX(0)";
    seen(story.id);
  }, [seen, story.id]);

  useEffect(() => {
    if (paused || held || viewersShown || reporting) {
      video.current?.pause();
      return;
    }
    void video.current?.play().catch(() => undefined);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let previous: number | null = null;
    const advance = (time: number) => {
      if (previous !== null) elapsed.current += Math.min(time-previous, 80);
      previous = time;
      const proportion = Math.min(1,elapsed.current/duration);
      if (bar.current && !reduced) bar.current.style.transform = `scaleX(${proportion})`;
      if (Date.now() >= Date.parse(story.expires_at) || proportion >= 1) open(nextId ?? null);
      else frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [story.id, story.expires_at, nextId, open, paused, held, viewersShown, reporting, duration]);

  async function showViewers() {
    if (!story.mine) return;
    setViewersShown(true); setViewers([]);
    try {
      const response = await fetch(`/api/community?type=viewers&id=${story.id}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Viewer list is unavailable.");
      setViewers((await response.json()).items);
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Try again."); setError(true); }
  }

  return <dialog className="story-viewer" aria-label="Story viewer" ref={dialog}
    onCancel={(event) => { event.preventDefault(); if (viewersShown) setViewersShown(false); else open(null); }}
    onKeyDown={(event) => {
      if (event.key === "ArrowRight") { event.preventDefault(); open(nextId ?? null); }
      if (event.key === "ArrowLeft" && previousId) { event.preventDefault(); open(previousId); }
      if (event.key === " " && event.target === event.currentTarget) { event.preventDefault(); setPaused(!paused); }
    }}>
    <div className="story-screen">
      <div className="story-head">
        <div className="story-progress" aria-hidden="true">
          {(sequence.length > 1 ? sequence : [story]).map((item) => <span key={item.id} data-completed={stories.indexOf(item) < index}>
            {item.id === story.id && <div className="story-progress-bar" ref={bar} />}
          </span>)}
        </div>
        <div className="row between">
          <div className="row"><Avatar name={story.author.name}/><strong>{story.author.name}</strong>{story.pinned && <Badge type="owner" />}</div>
          <IconButton label="Close story viewer" onClick={() => open(null)}><X /></IconButton>
        </div>
      </div>
      <div className="story-stage" onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("button,a")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = { y: event.clientY, x: event.clientX, time: performance.now() };
        setHeld(true);
      }} onPointerUp={(event) => {
        const start = gesture.current;
        gesture.current = null; setHeld(false);
        if (!start) return;
        if (event.clientY-start.y > 72) open(null);
        else if (start.y-event.clientY > 72) void showViewers();
        else if (performance.now()-start.time < 280 && Math.abs(event.clientY-start.y) < 20) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (start.x < bounds.left+bounds.width/2) { if (previousId) open(previousId); } else open(nextId ?? null);
        }
      }} onPointerCancel={() => { gesture.current = null; setHeld(false); }}>
        {story.kind === "quote" && <QuoteCard quote={story.quote ?? ""} style={story.style ?? { background: "charcoal", font: "display", attribution: "" }}/>}
        {story.kind === "photo" && story.media_key && <img src={mediaUrl(story.media_key)} alt={story.alt} />}
        {story.kind === "video" && story.media_key && <video ref={video} src={mediaUrl(story.media_key)} poster={story.poster_key ? mediaUrl(story.poster_key) : undefined}
          playsInline muted preload="none" autoPlay aria-label={story.alt} onLoadedMetadata={(event) => setDuration(Math.min(15_000,event.currentTarget.duration*1000) || 5000)} />}
      </div>
      <div className="story-actions stack">
        <div className="row between"><IconButton label="Previous story" disabled={!previousId} onClick={() => previousId && open(previousId)}><ChevronLeft /></IconButton>
          <IconButton label={paused ? "Play story" : "Pause story"} onClick={() => setPaused(!paused)}>{paused ? <Play /> : <Pause />}</IconButton>
          <IconButton label="Next story" onClick={() => open(nextId ?? null)}><ChevronRight /></IconButton></div>
        <div className="row between">
          {story.mine ? <button type="button" className="text-link row" onClick={() => void showViewers()}><Eye size={18}/> Viewers</button> :
            <div className="row">{(["🔥", "💪"] as const).map((icon) => <button key={icon} type="button" className="reaction" aria-label={`React ${icon}`} onClick={async () => {
              try { await post("/api/community", { action: "story-react", id: story.id, emoji: icon }); setError(false); setMessage("Reaction sent."); }
              catch (cause) { setError(true); setMessage(cause instanceof Error ? cause.message : "Try again."); }
            }}>{icon}</button>)}</div>}
          <Report type="story" id={story.id} changeOpen={setReporting} />
        </div>
        <Toast message={message} error={error}/>
      </div>
      <BottomSheet title={`Seen by ${viewers.length}`} open={viewersShown} close={() => setViewersShown(false)}>
        {!viewers.length && <p className="muted">No viewers to show.</p>}
        {viewers.map((viewer) => <p key={viewer.handle}>{viewer.name} <span className="muted">@{viewer.handle}</span></p>)}
      </BottomSheet>
    </div>
  </dialog>;
}
