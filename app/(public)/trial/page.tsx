import { TrialForm } from "@/components/storefront/trial-form";
import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Book a free trial", "/trial", "Request a free trial at KD Fitness Gym. Choose a preferred day and tell us what you want to train for.");

export default function TrialPage() {
  return <main id="main-content" data-hide-public-dock className="form-frame public-form">
    <p className="eyebrow">Free trial</p><h1>Your first session.</h1><p className="page-copy">Tell us when you’d like to train. Reception will confirm your slot.</p>
    <TrialForm />
  </main>;
}
