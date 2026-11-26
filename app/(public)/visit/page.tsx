import { Phone, MessageCircle, MapPin } from "lucide-react";
import { ButtonLink, Card } from "@/components/ui/primitives";
import { LazyMap, OpenStatus } from "@/components/storefront/visit-details";
import { whatsApp } from "@/config/site";
import { currentSite } from "@/lib/site-settings/read";
import { dayLabels, openStatus } from "@/lib/site-settings/hours";
import { publicMetadata } from "@/lib/site-settings/seo";

export const metadata = publicMetadata("Visit KD Fitness", "/visit", "Find KD Fitness Gym, check opening hours and plan your visit.");

export default async function Visit() {
  const site = await currentSite();
  const chat = whatsApp(site.whatsapp, "Hi KD Fitness, I’m planning to visit. Could you tell me about opening hours?");
  return <main id="main-content" className="member-frame public-form stack">
    <p className="eyebrow"><MapPin size={16}/> Visit KD</p><h1>Find the floor.</h1>
    <Card className="stack"><h2>Location</h2><p>{site.address || "The gym address will be added here."}</p>
      {site.mapsUrl && <ButtonLink href={site.mapsUrl} variant="ghost">Open in Google Maps</ButtonLink>}
      <LazyMap url={site.mapsEmbedUrl}/><p className="muted">{site.parking || "Parking details will be confirmed by reception."}</p>
    </Card>
    <Card className="stack"><h2>Opening hours</h2><OpenStatus hours={site.hours} initial={openStatus(site.hours, new Date())}/>
      <ul>{site.hours.map((shift, index) => <li key={index}>{shift.days.map((day) => dayLabels[day]).join(", ")} · {shift.opens}–{shift.closes} IST</li>)}</ul>
    </Card>
    <div className="form-actions">
      {site.phone && <ButtonLink href={`tel:${site.phone}`} variant="ghost"><Phone size={18}/> Call now</ButtonLink>}
      {chat && <ButtonLink href={chat} variant="ghost"><MessageCircle size={18}/> WhatsApp us</ButtonLink>}
      <ButtonLink href="/trial">Book a free trial</ButtonLink>
    </div>
  </main>;
}
