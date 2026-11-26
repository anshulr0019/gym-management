import Link from "next/link";
import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Privacy policy", "/privacy", "How KD Fitness handles member and trial booking data.");

export default function Privacy() {
  return <main id="main-content" className="member-frame public-form policy-copy">
    <p className="eyebrow">Draft for owner review</p><h1>Privacy policy</h1>
    <p>KD Fitness Gym handles the personal data you give us when you request a trial, sign in or use the member community. This draft is written for review under India’s Digital Personal Data Protection Act, 2023 and the applicable rules.</p>
    <h2>Data we use</h2>
    <p>We collect trial contact details, goals and preferred times to respond to booking requests. Sign-in uses an email address or a Google account. Member profiles include a display name, handle, age confirmation, training division, bodyweight and any avatar, bio or goal you choose to save. We store the lifts, posts, stories, reactions, views and reports you submit.</p>
    <h2>Who can see it</h2>
    <p>Approved members can see the community and lift proof. Public leaderboards disclose display names, lift names, weights and verification. Exact bodyweight is private by default. Relative scores and weight classes can indicate approximate bodyweight. Public progress photos may appear on the home page when you authorize public visibility and the owner features them.</p>
    <p>Supabase provides sign-in and database services, Cloudflare hosts the app and media storage, and Resend delivers email. Google receives requests when you use Google sign-in or choose to load a map. WhatsApp receives the information you choose to send from a WhatsApp link.</p>
    <h2>How long we keep it</h2>
    <p>Stories are accessible for 24 hours. We target deleting their media within 48 hours. Owner-removed lifts and posts may be retained privately for up to 90 days for disputes. Trial request records are kept for up to 180 days. Moderation logs keep limited details needed to document decisions.</p>
    <h2>Your choices and requests</h2>
    <p>You can update your profile, change bodyweight visibility and delete your account in Profile settings. You can also ask for access, correction, erasure, withdrawal of consent, grievance redressal or nomination by contacting reception through the <Link href="/visit">visit page</Link>. Account deletion removes your community profile and content and queues uploaded media for deletion.</p>
    <p>Membership is for adults aged 18 and over. Tell the gym if you believe a minor’s data was submitted to the community.</p>
  </main>;
}
