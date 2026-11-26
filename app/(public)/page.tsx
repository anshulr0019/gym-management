import { currentSite, memberTransformations } from "@/lib/site-settings/read";
import { dayLabels } from "@/lib/site-settings/hours";
import { publicMetadata } from "@/lib/site-settings/seo";
import { publicClient } from "@/lib/supabase/server";
import { mediaUrl } from "@/lib/media/shared";
import { Dumbbell, Flame, MapPin, MessageCircle, ShieldCheck } from "lucide-react";
import { whatsApp } from "@/config/site";
import { Badge, ButtonLink } from "@/components/ui/primitives";
import { PlanDeck } from "@/components/storefront/plan-deck";
import { Counter } from "@/components/ui/controls";
import { SectionReveals, Ticker, Transformation, Zones } from "@/components/storefront/interactions";

const samples = [
  { name: "@anvil_demo", lift: "Deadlift", weight: 200 }, { name: "@rack_demo", lift: "Deadlift", weight: 185 },
  { name: "@plates_demo", lift: "Deadlift", weight: 170 }, { name: "@iron_demo", lift: "Deadlift", weight: 160 },
  { name: "@grip_demo", lift: "Deadlift", weight: 152.5 }, { name: "@chalk_demo", lift: "Deadlift", weight: 150 },
  { name: "@floor_demo", lift: "Deadlift", weight: 145 }, { name: "@rep_demo", lift: "Deadlift", weight: 137.5 },
  { name: "@bar_demo", lift: "Deadlift", weight: 130 }, { name: "@lift_demo", lift: "Deadlift", weight: 125 },
];

const proofs = [
  { title: "Train with intent", copy: "Learn the movement. Build the habit. Make every rep count.", Icon: Dumbbell },
  { title: "Put it on the board", copy: "Log a real lift and give yourself a number to beat.", Icon: ShieldCheck },
  { title: "Show up again", copy: "Train around people who know what it takes to keep going.", Icon: Flame },
];

function Barbell() {
  return <svg className="barbell" role="img" aria-label="Illustrated barbell with competition plates" viewBox="0 0 380 164">
    <rect x="16" y="76" width="348" height="12" rx="6" fill="#d1d0cd" />
    <path d="M150 78h80m-80 8h80" stroke="#68686b" strokeDasharray="2 3" />
    {[[-1, 96, "#db514b", 122], [-1, 77, "#5478e3", 106], [-1, 59, "#e7bd4d", 88], [-1, 42, "#62a972", 64],
      [1, 266, "#db514b", 122], [1, 286, "#5478e3", 106], [1, 305, "#e7bd4d", 88], [1, 324, "#62a972", 64]].map(([side, x, fill, height], index) =>
      <rect className="barbell-plate" key={index} data-step={index % 4} style={{ "--side": side } as React.CSSProperties} x={x} y={(164 - Number(height)) / 2} width="15" height={height} rx="4" fill={String(fill)} />)}
  </svg>;
}

export const metadata = publicMetadata("KD Fitness Gym", "/", "Train with purpose at KD Fitness Gym. Explore the training floor, check verified lifts, and request a free trial.");

export default async function HomePage() {
  const db = publicClient(60);
  const live = publicClient();
  const [site, featured, metrics, recent, podium] = await Promise.all([
    currentSite(),
    memberTransformations(),
    db?.rpc("storefront_metrics").maybeSingle<{ members: number; kilos: number }>(),
    live?.rpc("recent_verified_lifts"),
    live?.rpc("leaderboard", { lift_slug: "deadlift", group_name: "men", verified_only: true }),
  ]);
  const leaders = live ? ((podium?.data ?? []) as Array<{ display_name: string; weight_kg: number }>).map((entry) => ({ name: entry.display_name, weight: entry.weight_kg })) : samples;
  const ticker = live ? ((recent?.data ?? []) as Array<{ handle: string; lift_name: string; weight_kg: number }>).map((entry) => `@${entry.handle} — ${entry.lift_name} ${entry.weight_kg} kg`) :
    samples.slice(0, 3).map((entry) => `Demo ${entry.name} — ${entry.lift} ${entry.weight} kg`);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "ExerciseGym", name: site.name, description: site.tagline,
    ...(site.address ? { address: { "@type": "PostalAddress", streetAddress: site.address, addressLocality: site.city || undefined, addressCountry: "IN" } } : {}),
    ...(site.geo ? { geo: { "@type": "GeoCoordinates", ...site.geo } } : {}),
    ...(site.phone ? { telephone: site.phone } : {}),
    ...(site.instagram ? { sameAs: [`https://www.instagram.com/${site.instagram.replace(/^@/, "")}/`] } : {}),
    ...(site.plans.some((plan) => plan.price !== null) ? { priceRange: site.plans.filter((plan) => plan.price !== null).map((plan) => `₹${plan.price}`).join(" / ") } : {}),
    openingHoursSpecification: site.hours.map((shift) => ({
      "@type": "OpeningHoursSpecification", dayOfWeek: shift.days.map((day) => ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][day]),
      opens: shift.opens, closes: shift.closes,
    })),
  };
  const chat = whatsApp(site.whatsapp, "Hi KD Fitness, I’d like to book a free trial.");
  return <main id="main-content">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <SectionReveals />
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-backdrop" aria-hidden="true"><div className="hero-photo-label"><span />GYM PHOTO PLACEHOLDER</div></div>
      <div className="frame hero-content">
        <div className="hero-copy">
          <p className="brand-kicker"><i /> STRENGTH · FITNESS · COMMUNITY</p>
          <h1 id="hero-title">KD <em>FITNESS</em><span className="sr-only"> Gym</span></h1>
          <p className="hero-tagline">{site.tagline}</p>
          <p className="hero-description">Get stronger, train together, and earn every kilo you put on the board.</p>
        </div>
        <div className="hero-actions"><ButtonLink href="/trial">Book a free trial</ButtonLink>
          {chat ? <ButtonLink href={chat} variant="ghost"><MessageCircle size={19} /> WhatsApp us</ButtonLink> : <ButtonLink href="/visit" variant="ghost">Plan your visit</ButtonLink>}
        </div>
      </div>
    </section>
    {!!ticker.length && <Ticker entries={ticker} />}
    <section className="frame section">
      <p className="eyebrow">Why KD</p><h2 data-reveal>Real work.<br /><em>Real progress.</em></h2>
      <div className="proof-grid">{proofs.map(({ title, copy, Icon }) => <article className="proof" key={title}><Icon aria-hidden="true" size={28}/><h3>{title}</h3><p>{copy}</p></article>)}</div>
    </section>
    <section className="section load-section">
      <div className="frame load-grid">
        <div><p className="eyebrow">Training floor</p><h2 data-reveal>Load the bar.</h2><Barbell /></div>
        <dl className="stats-grid">{[
          { label: "Members", value: metrics?.data?.members ?? null }, { label: "Kg lifted this month", value: metrics?.data?.kilos ?? null },
          { label: "Years open", value: site.openedYear ? new Date().getFullYear() - site.openedYear : null },
          { label: "Training disciplines", value: site.trainers.length },
        ].map(({ label, value }) => <div key={label}><dt>{label}</dt><dd><Counter value={value}/></dd></div>)}</dl>
      </div>
    </section>
    <section className="frame section">
      <div className="section-title"><div><p className="eyebrow">Leaderboard <span>{live ? "· Men’s deadlift" : "· Sample lifts"}</span></p><h2 data-reveal>Earn your spot.</h2></div><ButtonLink href="/leaderboard" variant="ghost">See leaderboard</ButtonLink></div>
      <div className="podium">{[1, 0, 2].filter((index) => leaders[index]).map((index) => <article data-rank={index + 1} key={index} className="podium-block">
        <span className="podium-rank">{index + 1}</span><strong>{leaders[index].weight}<small> kg</small></strong><span className="podium-name">{leaders[index].name}</span>
      </article>)}</div>
      {!leaders.length && <p className="muted">Verified lifts will appear here.</p>}
      <ol className="rank-list" start={4}>{leaders.slice(3).map((row, index) => <li key={row.name} data-reveal>
        <span>{String(index + 4).padStart(2, "0")}</span><span>{row.name}</span><strong>{row.weight} kg</strong><Badge type="verified" />
      </li>)}</ol>
    </section>
    <section className="frame section zones-section">
      <p className="eyebrow">Explore the gym</p><h2 data-reveal>Find your zone.</h2><Zones zones={site.zones} />
      <div className="trainers"><h3>Coaching</h3>{site.trainers.map((trainer) => <article key={trainer.name}>
        {trainer.photo ? <img src={trainer.photo} alt={trainer.name} loading="lazy"/> : <div className="trainer-placeholder" role="img" aria-label="Trainer photo placeholder">PHOTO</div>}
        <div><strong>{trainer.name}</strong><p>{trainer.speciality}</p></div>
      </article>)}</div>
    </section>
    <section className="frame section plans-section">
      <div><p className="eyebrow">Membership</p><h2 data-reveal>Pick your pace.</h2><p>Find a plan that fits the way you train.</p><ButtonLink href="/plans" variant="ghost">See membership plans</ButtonLink></div>
      <PlanDeck plans={site.plans} />
    </section>
    <section className="frame section">
      <p className="eyebrow">Member transformations</p><h2 data-reveal>Progress takes reps.</h2>
      {featured.length ? <div className="stack">{featured.map((entry) => <article key={entry.id}><Transformation
        before={mediaUrl(entry.before.key)} after={mediaUrl(entry.after.key)} alt={entry.caption || "Member training progress"} />
        {entry.caption && <p>{entry.caption}</p>}
      </article>)}</div> : <Transformation />}
      <p className="muted">Member photos are featured with permission.</p>
    </section>
    <section className="frame section reviews-section">
      <p className="eyebrow">Google reviews</p><h2 data-reveal>From the gym floor.</h2>
      {site.reviews.length ? <div className="proof-grid">{site.reviews.map((review) => <blockquote className="proof" key={review.author}><p>{review.quote}</p><cite>{review.author}</cite></blockquote>)}</div> : <p>Member reviews will appear here when available.</p>}
    </section>
    <section className="visit-section section">
      <div className="frame visit-grid"><div><p className="eyebrow"><MapPin size={18}/> Visit KD</p><h2 data-reveal>See you on<br />the floor.</h2><p>{site.address || "Contact and opening hours will be published here."}</p>
      {site.area && site.city && <p>Strength training and gym memberships in {site.area}, {site.city}.</p>}
      {site.hours.map((shift, index) => <p key={index}>{shift.days.map((day) => dayLabels[day]).join(", ")} · {shift.opens}–{shift.closes} IST</p>)}
      <ButtonLink href="/visit" variant="ghost">Visit information</ButtonLink></div>
      <div className="map-placeholder" role="img" aria-label="Gym location map placeholder"><MapPin size={44}/><span>GYM LOCATION MAP PLACEHOLDER</span></div></div>
    </section>
    <section className="frame section final-cta"><h2 data-reveal>Your first rep<br />starts here.</h2><ButtonLink href="/trial">Book a free trial</ButtonLink></section>
  </main>;
}
