import Link from "next/link";
import { z } from "zod";
import { requirePage } from "@/lib/auth/session";
import { CreateChoices } from "@/components/community/create-choices";
import { PostForm } from "@/components/community/post-form";
import { StoryForm } from "@/components/community/story-form";
import { LiftForm } from "@/components/community/lift-form";

const params = z.object({ mode: z.enum(["lift", "post", "story"]).optional().catch(undefined), replace: z.uuid().optional().catch(undefined) });

export default async function CreatePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePage("member");
  const { mode, replace } = params.parse(await searchParams);
  if (mode === "lift") {
    const { data } = await actor.db.from("lift_types").select("id,slug,name,frozen,is_active").eq("is_active", true).order("sort");
    return <><Link href="/app/create" className="text-link">Back to create</Link><h1>{replace ? "Replace proof" : "Log a lift"}</h1><LiftForm types={data ?? []} bodyweight={actor.profile!.bodyweight_kg} replace={replace} /></>;
  }
  if (mode === "post" || mode === "story") {
    return <><Link className="text-link" href="/app/create">Back to create</Link>
      <h1>{mode === "post" ? "Share progress" : "Post a story"}</h1>
      {mode === "post" ? <PostForm /> : <StoryForm />}
    </>;
  }
  return <CreateChoices />;
}
