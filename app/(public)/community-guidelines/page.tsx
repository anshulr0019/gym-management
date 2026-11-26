import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Community guidelines", "/community-guidelines", "The rules for posting lifts, progress photos and stories at KD Fitness Gym.");

export default function Guidelines() {
  return <main id="main-content" className="member-frame public-form policy-copy">
    <p className="eyebrow">KD member community</p><h1>Community guidelines</h1>
    <h2>Earn the lift.</h2><p>Log the real weight, reps and date. Use clear, unedited proof recorded at KD Fitness. Submit a true single for a ranking. Multirep sets belong in the training log.</p>
    <h2>Respect the floor.</h2><p>No nudity, harassment, threats or body-shaming. Ask before filming or posting someone else. Crop bystanders out of your photo or record the lift again.</p>
    <h2>Adults only.</h2><p>You must be 18 or older to use the member community. Share only media you have permission to use.</p>
    <h2>Report problems.</h2><p>Use Report on any lift, post, story or profile. The gym owner reviews reports, can ask for better proof and may remove content or suspend access. Ask reception about a decision if you need to appeal.</p>
  </main>;
}
