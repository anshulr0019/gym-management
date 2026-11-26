import { Card, ButtonLink } from "@/components/ui/primitives";
import { PlanDeck } from "@/components/storefront/plan-deck";
import { whatsApp } from "@/config/site";
import { currentSite } from "@/lib/site-settings/read";
import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Membership plans", "/plans", "Compare KD Fitness Gym memberships and ask about training options.");

export default async function Plans() {
  const site = await currentSite();
  const chat = whatsApp(site.whatsapp, "Hi KD Fitness, I’d like to know about the Quarterly plan.");
  return <main id="main-content" className="member-frame public-form stack">
    <p className="eyebrow">Membership</p><h1>Pick your pace.</h1><p className="page-copy">Choose the time commitment that fits your training. Ask reception for current prices and plan inclusions.</p>
    <h2 className="sr-only">Membership options</h2>
    <PlanDeck plans={site.plans}/>
    <Card className="stack"><h2>Gym FAQs</h2>
      <details><summary>Can I try the gym first?</summary><p>Yes. Send a free trial request and the gym will confirm a time.</p></details>
      <details><summary>Can someone help me get started?</summary><p>Ask the team about an introduction to the gym or personal training when you request your visit.</p></details>
      <details><summary>What is included in my plan?</summary><p>Reception will confirm current floor access, timings and any separately priced coaching before you join.</p></details>
    </Card>
    <ButtonLink href="/trial">Book a free trial</ButtonLink>
    {chat && <ButtonLink href={chat} variant="ghost">WhatsApp us about plans</ButtonLink>}
  </main>;
}
