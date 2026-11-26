import { Avatar, ButtonLink } from "@/components/ui/primitives";
import { requirePage } from "@/lib/auth/session";
import { SignOut } from "@/components/auth/onboarding";
import { DeleteAccount, SettingsForm } from "@/components/community/settings-form";
import { TrainingDataPanel } from "@/components/training/training-preferences";
import { mediaUrl } from "@/lib/media/shared";

export default async function Settings() {
  const { profile, user } = await requirePage("member");
  const person = profile!;
  return (
    <div className="stack">
      <div className="row between">
        <h1>Profile settings</h1>
        <Avatar name={person.display_name} src={person.avatar_key ? mediaUrl(person.avatar_key) : null} />
      </div>
      <ButtonLink variant="ghost" href={`/app/u/${person.handle}`}>
        View your profile
      </ButtonLink>
      <SettingsForm profile={person} />
      <TrainingDataPanel accountId={user.id} />
      <SignOut />
      {person.role === "owner" ? <p className="muted">Owner accounts need a transfer of ownership before deletion.</p> : <DeleteAccount />}
    </div>
  );
}
