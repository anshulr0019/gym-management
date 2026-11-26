"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { BottomSheet, ConfirmDialog, Toast } from "@/components/ui/controls";
import { Transformation } from "@/components/storefront/interactions";
import { post } from "@/lib/client";
import { emoji } from "@/lib/community/schema";
import type { FeedItem, Reaction } from "@/lib/community/types";
import { mediaUrl } from "@/lib/media/shared";
import { PrCard } from "./pr-card";
import { Report } from "./report";

export function Reactions({ initial, kind, id }: { initial: Reaction[]; kind: "lift" | "post"; id: string }) {
  const [counts, setCounts] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <><div className="reaction-row" aria-label="Reactions">{emoji.map((icon) => {
    const reaction = counts.find((value) => value.emoji === icon);
    return <button type="button" key={icon} className="reaction" aria-pressed={reaction?.mine ?? false} disabled={busy}
      aria-label={`${icon} reaction, ${reaction?.count ?? 0}`} onClick={async () => {
        setBusy(true);
        try {
          const { value } = await post<{ value: boolean }>("/api/community", { action: "reaction", type: kind, id, emoji: icon });
          setCounts((previous) => [...previous.filter((entry) => entry.emoji !== icon),
            { emoji: icon, mine: value, count: Math.max(0, (reaction?.count ?? 0) + (value ? 1 : -1)) }]);
          setError("");
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Reaction failed."); }
        finally { setBusy(false); }
      }}>{icon} {reaction?.count ?? 0}</button>;
  })}</div><Toast message={error} error/></>;
}

function Comments({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ id: string; body: string }[]>([]);
  const [message, setMessage] = useState("");
  const load = async () => {
    const response = await fetch(`/api/community?type=comments&id=${id}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Comments are unavailable.");
    setItems((await response.json()).items);
  };
  return <><button className="text-link" type="button" onClick={() => {
    setOpen(true);
    void load().catch((error: Error) => setMessage(error.message));
  }}>Comments</button><BottomSheet title="Comments" open={open} close={() => setOpen(false)}>
    <div className="stack">{items.map((item) => <p key={item.id}>{item.body}</p>)}</div>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      try { await post("/api/community", { action: "comment", id, message: new FormData(form).get("message") }); form.reset(); await load(); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Try again."); }
    }}><label className="field">Comment<input required name="message" maxLength={220}/></label><Button>Post comment</Button></form>
    <Toast message={message} error />
  </BottomSheet></>;
}

export function FeedCard({ item, allowComments = false }: { item: FeedItem; allowComments?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState(false);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(item.kind !== "lift" && item.status === "hidden");
  const [reactionsOn, setReactionsOn] = useState(item.reactions_enabled);
  const [busy, setBusy] = useState(false);

  async function change(changeName: string) {
    setBusy(true);
    try {
      await post("/api/community", { action: "manage-post", id: item.id, change: changeName });
      if (changeName === "delete") setRemoved(true);
      if (changeName === "hide" || changeName === "unhide") setHidden(changeName === "hide");
      if (changeName.startsWith("reactions-")) setReactionsOn(changeName === "reactions-on");
      setOpen(false);
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Try again."); }
    finally { setBusy(false); }
  }

  if (removed) return <p role="status" className="toast">Post deleted.</p>;
  return <article className="card feed-card">
    <div className="row between"><Link className="row author-link" href={`/app/u/${item.author.handle}`}>
      <Avatar name={item.author.name} src={item.author.avatar ? mediaUrl(item.author.avatar) : null} />
      <span><strong>{item.author.name}</strong><small>@{item.author.handle}</small></span>
    </Link><Report type={item.kind === "lift" ? "lift" : "post"} id={item.id} /></div>
    {item.kind === "lift" ? <>
      <div className="row"><h3>{item.lift_name} · {item.weight} kg</h3>{item.is_pr ? <Badge type="pr" /> : <Badge type="verified" />}</div>
      <video controls playsInline preload="none" poster={mediaUrl(item.poster)} src={mediaUrl(item.video)} aria-label={item.alt}/>
      {item.note && <p>{item.note}</p>}
      {item.is_pr && item.reps === 1 && <PrCard lift={item.lift_name} weight={item.weight} handle={item.author.handle} />}
    </> : <>
      {item.kind === "progress" && item.photos.length === 2 ? <>
        <Transformation before={mediaUrl(item.photos[0].key)} after={mediaUrl(item.photos[1].key)} alt={item.caption || "Training progress"} />
        <p className="muted">{item.photos[0].date} to {item.photos[1].date}</p>
      </> : <div className={`photo-grid ${item.photos.length > 1 ? "photo-grid--multi" : ""}`}>
        {item.photos.map((photo) => <img key={photo.key} alt={photo.alt} width={photo.width} height={photo.height} loading="lazy" src={mediaUrl(photo.key)} />)}
      </div>}
      {item.caption && <p>{item.caption}</p>}
      {hidden && <p className="muted">Hidden from the feed.</p>}
      {item.mine && <button type="button" className="text-link" onClick={() => setOpen(true)}>Post options</button>}
      {allowComments && !hidden && <Comments id={item.id}/>}
    </>}
    {!hidden && reactionsOn && <Reactions initial={item.reactions} kind={item.kind === "lift" ? "lift" : "post"} id={item.id} />}
    <BottomSheet title="Post options" open={open} close={() => setOpen(false)}>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => void change(hidden ? "unhide" : "hide")}>{hidden ? "Show in feed" : "Hide post"}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => void change(reactionsOn ? "reactions-off" : "reactions-on")}>{reactionsOn ? "Turn off reactions" : "Turn on reactions"}</Button>
      <ConfirmDialog title="Delete this post?" label="Delete post" confirm={() => void change("delete")}>The post and its photos will be queued for deletion.</ConfirmDialog>
      <Toast message={error} error/>
    </BottomSheet>
  </article>;
}

export function Feed({ initial, allowComments }: { initial: FeedItem[]; allowComments: boolean }) {
  const [items, setItems] = useState(initial);
  const [hasMore, setHasMore] = useState(initial.length === 10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sentinel = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  const last = items.at(-1);
  const load = useCallback(async () => {
    if (!last || !hasMore || loading.current) return;
    loading.current = true;
    setBusy(true);
    try {
      const query = new URLSearchParams({ type: "feed", time: last.created_at, id: last.id });
      const response = await fetch(`/api/community?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Couldn’t load more posts. Try again.");
      const extra: FeedItem[] = (await response.json()).items;
      setItems((previous) => [...previous, ...extra.filter((entry) => !previous.some((item) => item.id === entry.id))]);
      setHasMore(extra.length === 10);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Try again."); }
    finally { setBusy(false); loading.current = false; }
  }, [last, hasMore]);

  useEffect(() => {
    if (!sentinel.current || error || !hasMore) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) void load(); }, { rootMargin: "220px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [load, error, hasMore]);

  return <div className="stack">
    {!items.length && <EmptyState title="The gym floor is quiet"><p>Share a lift or show the work behind your progress.</p></EmptyState>}
    {items.map((item) => <FeedCard key={item.id} item={item} allowComments={allowComments} />)}
    {busy && <Skeleton label="Loading posts" />}
    {hasMore && <div ref={sentinel}><Button variant="ghost" type="button" disabled={busy} onClick={() => void load()}>Load more</Button></div>}
    <Toast message={error} error />
  </div>;
}
