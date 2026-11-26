import Link from "next/link";
import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Terms", "/terms", "Terms for trial requests and the KD Fitness Gym member community.");

export default function Terms() {
  return <main id="main-content" className="member-frame public-form policy-copy">
    <p className="eyebrow">Draft for owner review</p><h1>Terms of use</h1>
    <h2>Free trials</h2><p>A submitted form is a request. Reception confirms the date and time. Membership prices and inclusions are confirmed by the gym.</p>
    <h2>Membership access</h2><p>The member community is for approved users aged 18 and over. Keep your sign-in codes private. Use the current reception code only if the gym has invited you to enter it.</p>
    <h2>Content and moderation</h2><p>You grant the gym permission to host and show the content you submit according to its visibility setting. The owner can verify lifts, request new proof, remove material and suspend accounts for violations of the <Link href="/community-guidelines">community guidelines</Link>. Use reception for an appeal.</p>
    <h2>Training</h2><p>Train within your limits and follow instructions from the gym floor team. Leaderboard results do not prescribe a weight or training plan for anyone else.</p>
  </main>;
}
