import Link from "next/link";
import { studioActor } from "@/lib/operations/server";
import { permitted, sections, type Section } from "@/lib/operations/shared";
import { OperationsPage } from "@/components/operations/page";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requirePage } from "@/lib/auth/session";
import { decryptJoinCode } from "@/lib/auth/secrets";
import { Button, ButtonLink, Card, EmptyState, Pill } from "@/components/ui/primitives";
import { SiteEditor } from "@/components/studio/site-editor";
import { LiftReview, StudioAction, StudioForm } from "@/components/studio/actions";
import { mediaUrl } from "@/lib/media/shared";
import { site, whatsApp } from "@/config/site";

const pages = z.enum(["moderation", "members", "leaderboard", "stories", "leads", "site-content", "join-code", "audit-log"]);
const filters = z.object({ q: z.string().trim().max(50).catch(""), member: z.uuid().optional().catch(undefined) });
type Member = { id: string; handle: string; display_name: string; role: string; status: string; fake_strikes: number; request_status: string | null };

export default async function StudioSection({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, unknown>> }) {
  const path = (await params).section;
  const query = await searchParams;
  const { role } = await studioActor();
  if (sections.includes(path as Section) && !(path === "members" && typeof query.member === "string")) {
    const section = path as Section;
    if (!permitted(role, section)) redirect(role === "trainer" ? "/studio/pt" : "/studio");
    return <OperationsPage section={section} role={role} query={query} />;
  }
  if (role !== "owner") redirect("/studio");
  const page = pages.safeParse(path === "community-members" ? "members" : path);
  if (!page.success) notFound();
  const { db } = await requirePage("owner");
  const { q, member } = filters.parse(await searchParams);
  if (page.data === "moderation") {
    const [lifts, reports] = await Promise.all([
      db.from("lifts").select("id,status,user_id,weight_kg,reps,performed_on,note,removed_reason,alt,video_key,poster_key").order("created_at", { ascending: false }).limit(60),
      db.from("reports").select("*").eq("status", "open").order("created_at", { ascending: false }).limit(60),
    ]);
    const postIds = (reports.data ?? []).filter((report) => report.target_type === "post").map((report) => report.target_id);
    const storyIds = (reports.data ?? []).filter((report) => report.target_type === "story").map((report) => report.target_id);
    const [reportedPosts, reportedStories] = await Promise.all([
      postIds.length ? db.from("posts").select("id,caption,status,post_media(key,alt)").in("id", postIds) : null,
      storyIds.length ? db.from("stories").select("id,kind,quote_text,alt,media_key,poster_key").in("id", storyIds).gt("expires_at", new Date().toISOString()).is("removed_at", null) : null,
    ]);
    return <><h1>Moderation</h1><div className="stack">
      <h2 className="subhead">Open reports</h2>
      {!reports.data?.length && <p className="muted">No open reports.</p>}
      {reports.data?.map((report) => {
        const reportedPost = reportedPosts?.data?.find((entry) => entry.id === report.target_id);
        const reportedStory = reportedStories?.data?.find((entry) => entry.id === report.target_id);
        return <Card key={report.id} className="stack">
        <h3>{report.reason}</h3><p>{report.details}</p><p className="muted">{report.target_type} · {report.target_id}</p>
        {report.target_type === "lift" && <a className="text-link" href={`#lift-${report.target_id}`}>Find lift proof</a>}
        {report.target_type === "profile" && <Link className="text-link" href={`/studio/members?member=${report.target_id}`}>View reported member</Link>}
        {reportedPost && <>
          <p>{reportedPost.caption}</p>
          <div className="photo-grid photo-grid--multi">{reportedPost.post_media.map((photo) => <img key={photo.key} loading="lazy" alt={photo.alt} src={mediaUrl(photo.key)}/>)}</div>
          {reportedPost.status !== "removed" && <StudioAction action="post-remove" id={report.target_id} label="Remove post" reason danger/>}
        </>}
        {reportedStory && <>
          {reportedStory.kind === "quote" && <p>{reportedStory.quote_text}</p>}
          {reportedStory.kind === "photo" && <img loading="lazy" alt={reportedStory.alt} src={mediaUrl(reportedStory.media_key)}/>}
          {reportedStory.kind === "video" && <video controls playsInline preload="none" aria-label={reportedStory.alt}
            src={mediaUrl(reportedStory.media_key)} poster={mediaUrl(reportedStory.poster_key)}/>}
          <StudioAction action="story-remove" id={report.target_id} label="Remove story" reason danger/>
        </>}
        <div className="form-actions"><StudioAction action="report-dismiss" id={report.id} label="Dismiss" /><StudioAction action="report-resolve" id={report.id} label="Mark resolved" /></div>
      </Card>;
      })}
      <h2 className="subhead">Lift proof</h2>
      {!lifts.data?.length && <p className="muted">No lifts to review.</p>}
      {lifts.data?.sort((a, b) => Number(a.status !== "unverified") - Number(b.status !== "unverified")).map((lift) => <div key={lift.id} id={`lift-${lift.id}`}><LiftReview lift={lift}>
        <video controls playsInline preload="none" src={mediaUrl(lift.video_key)} poster={mediaUrl(lift.poster_key)} aria-label={lift.alt} />
        {!!reports.data?.some((report) => report.target_id === lift.id) && <p>Reports: {reports.data.filter((report) => report.target_id === lift.id).map((report) => report.reason).join(", ")}</p>}
      </LiftReview></div>)}
    </div></>;
  }
  if (page.data === "members") {
    const { data } = await db.rpc("studio_members", { search: q });
    const members = (data ?? []) as unknown as Member[];
    const memberLifts = member ? (await db.from("lifts").select("id,weight_kg,removed_reason,status").eq("user_id", member).limit(20)).data : null;
    const memberPosts = member ? (await db.from("posts").select("id,caption,status").eq("user_id", member).limit(20)).data : null;
    const strikes = member ? (await db.from("audit_log").select("id,action,reason,created_at").in("target_id", (memberLifts ?? []).map((lift) => lift.id)).order("created_at", { ascending: false }).limit(30)).data : null;
    return <><h1>Members</h1><form method="get" className="form-stack"><label className="field">Search by name or handle<input defaultValue={q} name="q" maxLength={50} /></label><Button>Search members</Button></form>
      <div className="stack studio-list">{members.map((person) => <Card key={person.id} className="stack">
        <div className="row between"><div><h3>{person.display_name}</h3><Link className="text-link" href={`/studio/members?member=${person.id}&q=${encodeURIComponent(q)}`}>@{person.handle} activity</Link></div><Pill tone={person.fake_strikes >= 3 ? "danger" : "default"}>{person.fake_strikes >= 3 ? `${person.fake_strikes} fake strikes · Review` : person.status}</Pill></div>
        {person.request_status === "pending" && <div className="form-actions"><StudioAction action="approve" id={person.id} label="Approve member"/><StudioAction action="deny" id={person.id} label="Deny request"/></div>}
        {person.role !== "owner" && <StudioAction action={person.status === "active" ? "ban" : "unban"} id={person.id} label={person.status === "active" ? "Suspend member" : "Restore access"} reason danger={person.status === "active"} />}
        {member === person.id && <div className="stack"><strong>Recent lifts and posts</strong>
          {memberLifts?.map((lift) => <p key={lift.id}>{lift.weight_kg} kg · {lift.status} {lift.removed_reason}</p>)}
          {memberPosts?.map((post) => <p key={post.id}>{post.caption || "Photo post"} · {post.status}</p>)}
          <strong>Moderation history</strong>{strikes?.map((entry) => <p key={entry.id}>{entry.action} · {entry.reason ?? "—"} · {entry.created_at.slice(0, 10)}</p>)}</div>}
      </Card>)}</div>
    </>;
  }
  if (page.data === "leaderboard") {
    const [types, weights] = await Promise.all([db.from("lift_types").select("*").order("sort"), db.from("weight_classes").select("*").order("minimum")]);
    return <><h1>Leaderboard manager</h1><div className="stack">
      {[...(types.data ?? []), null].map((type) => <Card key={type?.id ?? "new"} className="stack">
        <h3>{type?.name ?? "New lift type"}</h3>
        <StudioForm action="lift-type-save" id={type?.id} label={type ? "Save lift type" : "Add lift type"} parse="lift-type">
          <label className="field">Name<input name="name" required defaultValue={type?.name} maxLength={48}/></label>
          <label className="field">Slug<input name="slug" required pattern="[a-z0-9][a-z0-9-]+" defaultValue={type?.slug} readOnly={Boolean(type)}/></label>
          <label className="field field-check"><input name="active" type="checkbox" defaultChecked={type?.is_active ?? true}/> Visible</label>
          <label className="field field-check"><input name="frozen" type="checkbox" defaultChecked={type?.frozen ?? false}/> Freeze new submissions</label>
        </StudioForm>
        {type && <details><summary>Monthly board reset</summary><p>Clear this month’s results through today. All-time history stays visible.</p><StudioAction action="month-reset" id={type.id} label="Reset monthly board" /></details>}
      </Card>)}
      <h2 className="subhead">Weight classes</h2>
      {[...(weights.data ?? []), null].map((weight) => <Card key={weight?.id ?? "new"}><StudioForm action="weight-save" id={weight?.id} label={weight ? "Save weight class" : "Add weight class"} parse="weight">
        <label className="field">Label<input name="name" required defaultValue={weight?.label} maxLength={30}/></label>
        <div className="input-pair"><label className="field">Min kg<input name="min" required type="number" min={0} step=".1" defaultValue={weight?.minimum}/></label>
        <label className="field">Max kg (exclusive)<input name="max" required type="number" min={1} step=".1" defaultValue={weight?.maximum}/></label></div>
      </StudioForm></Card>)}
    </div></>;
  }
  if (page.data === "stories") {
    const { data } = await db.from("stories").select("id,kind,quote_text,media_key,poster_key,is_pinned,alt").is("removed_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(60);
    return <><h1>Stories</h1><div className="stack">{!data?.length && <EmptyState title="No active stories"><p>New stories appear here until they expire.</p></EmptyState>}
      {data?.map((story) => <Card key={story.id} className="stack">
        {story.is_pinned && <Pill tone="accent">Quote of the day</Pill>}
        {story.kind === "video" ? <video controls playsInline preload="none" poster={mediaUrl(story.poster_key)} src={mediaUrl(story.media_key)} aria-label={story.alt}/> :
          story.kind === "photo" ? <img loading="lazy" src={mediaUrl(story.media_key)} alt={story.alt}/> : <h3>{story.quote_text}</h3>}
        {story.kind === "quote" && <StudioAction action="story-pin" id={story.id} label="Pin quote of the day"/>}
        <StudioAction action="story-remove" id={story.id} label="Remove story" reason danger />
      </Card>)}</div></>;
  }
  if (page.data === "leads") {
    const { data } = await db.from("leads").select("*").order("created_at", { ascending: false }).limit(100);
    return <><div className="row between"><h1>Trial leads</h1><a className="button button--ghost" href="/api/studio/leads-export">Export CSV</a></div>
      <div className="stack">{!data?.length && <EmptyState title="No trial requests"><p>New booking requests appear here.</p></EmptyState>}
        {data?.map((lead) => <Card key={lead.id} className="stack">
          <h3>{lead.name}</h3><p>{lead.slot} · {lead.goal}</p><p className="muted">{lead.phone} · {lead.source}</p>
          <ButtonLink variant="ghost" href={whatsApp(lead.phone, `Hi ${lead.name}, KD Fitness here. We received your free trial request for ${lead.slot}. Can we confirm your visit?`)!}>WhatsApp this lead</ButtonLink>
          <StudioForm action="lead-status" id={lead.id} label="Save lead"><label className="field">Status<select name="status" defaultValue={lead.status}>
            <option value="new">New</option><option value="contacted">Contacted</option><option value="joined">Joined</option><option value="not_interested">Not interested</option>
          </select></label><label className="field">Notes<textarea name="notes" maxLength={400} defaultValue={lead.notes}/></label></StudioForm>
        </Card>)}</div></>;
  }
  if (page.data === "site-content") {
    const [settings, transformations] = await Promise.all([
      db.from("site_settings").select("value").eq("key", "site").maybeSingle(),
      db.from("posts").select("id,caption,featured").eq("kind", "progress").eq("visibility", "public").eq("status", "active").limit(30),
    ]);
    const current = settings.data?.value ?? site;
    return <><h1>Site content</h1><div className="stack">
      <SiteEditor initial={current} />
      <Card><StudioForm action="announce" label="Send member announcement"><label className="field">Member announcement<textarea required name="reason" maxLength={160}/></label></StudioForm></Card>
      <h2 className="subhead">Featured transformations</h2>{transformations.data?.map((post) => <Card key={post.id} className="stack"><p>{post.caption || "Member transformation"}</p>
        <StudioAction action={post.featured ? "post-unfeature" : "post-feature"} id={post.id} label={post.featured ? "Unfeature" : "Feature on home page"}/></Card>)}
    </div></>;
  }
  if (page.data === "join-code") {
    const { data } = await db.from("join_codes").select("encrypted_code,expires_at").eq("active", true).gt("expires_at", new Date().toISOString()).maybeSingle();
    return <><h1>Gym join code</h1><Card className="stack"><h3>{data ? decryptJoinCode(data.encrypted_code) : "No active code"}</h3>
      {data && <p className="muted">Expires {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(data.expires_at))}</p>}
      <StudioForm action="join-regenerate" label="Regenerate join code" parse="join"><label className="field">Valid for days<input required name="days" type="number" min={1} max={90} defaultValue={7}/></label></StudioForm>
    </Card></>;
  }
  const { data } = await db.from("audit_log").select("*").order("created_at", { ascending: false }).limit(200);
  return <><h1>Audit log</h1><div className="stack">{!data?.length && <p>No owner actions recorded.</p>}
    {data?.map((entry) => <Card key={entry.id}><h3>{entry.action.replaceAll("-", " ")}</h3><p>{entry.reason}</p>
      <p className="muted">{entry.target_type} · {entry.target_id ?? "—"}</p><small>{new Date(entry.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · Owner {entry.actor_id ?? "deleted"}</small></Card>)}</div></>;
}
