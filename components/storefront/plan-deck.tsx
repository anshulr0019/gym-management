import { planPrice, type Site } from "@/config/site";
import { Pill } from "@/components/ui/primitives";

export function PlanDeck({ plans }: { plans: Site["plans"] }) {
  return <div className="plan-deck">{plans.map((plan, index) => <article key={plan.name} className={`plan-card ${plan.popular ? "plan-card--featured" : ""}`} style={{ "--stack": index } as React.CSSProperties}>
    <div className="row between"><h3>{plan.name}</h3>{plan.popular && <Pill tone="accent">Recommended</Pill>}</div>
    <p>{plan.caption}</p><strong>{planPrice(plan.price)}</strong>
  </article>)}</div>;
}
