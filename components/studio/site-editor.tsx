"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { dayLabels } from "@/lib/site-settings/hours";
import { useStudio } from "./actions";

type Shift = { days: readonly number[]; opens: string; closes: string };
type Plan = { name: string; price: number | null; caption: string; popular?: boolean };

export function SiteEditor({ initial }: { initial: { announcement: string; hours: readonly Shift[]; plans: readonly Plan[] } }) {
  const [hours, setHours] = useState<Shift[]>([...initial.hours]);
  const [plans, setPlans] = useState<Plan[]>([...initial.plans]);
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const { busy, error, notice, submit } = useStudio();

  function changeShift(index: number, changes: Partial<Shift>) {
    setHours((existing) => existing.map((shift, position) => position === index ? { ...shift, ...changes } : shift));
  }
  function changePlan(index: number, changes: Partial<Plan>) {
    setPlans((existing) => existing.map((plan, position) => position === index ? { ...plan, ...changes } : plan));
  }

  return <form className="form-stack" onSubmit={(event) => {
    event.preventDefault();
    void submit({ action: "site-save", settings: { announcement, hours, plans } });
  }}>
    <Card className="stack"><h2>Announcement</h2><label className="field">Public banner text<input maxLength={160} value={announcement} onChange={(event) => setAnnouncement(event.target.value)}/></label></Card>
    <Card className="stack"><h2>Opening hours</h2>
      {hours.map((shift, index) => <fieldset key={index} className="studio-fieldset stack">
        <legend>Shift {index + 1}</legend>
        <div className="shift-days">{dayLabels.map((day, dayIndex) => <label key={day}>
          <input type="checkbox" checked={shift.days.includes(dayIndex)} onChange={(event) => {
            const days = event.target.checked ? [...shift.days, dayIndex].sort() : shift.days.filter((value) => value !== dayIndex);
            changeShift(index, { days });
          }}/>{day}
        </label>)}</div>
        <div className="input-pair"><label className="field">Opens (IST)<input type="time" required value={shift.opens} onChange={(event) => changeShift(index, { opens: event.target.value })}/></label>
          <label className="field">Closes (IST)<input type="time" required value={shift.closes} onChange={(event) => changeShift(index, { closes: event.target.value })}/></label></div>
        <Button type="button" variant="ghost" onClick={() => setHours((previous) => previous.filter((_, position) => position !== index))}>Remove shift</Button>
      </fieldset>)}
      <Button type="button" variant="ghost" disabled={hours.length >= 21} onClick={() => setHours([...hours, { days: [1, 2, 3, 4, 5, 6], opens: "06:00", closes: "21:00" }])}>Add opening shift</Button>
    </Card>
    <Card className="stack"><h2>Plans and prices</h2>
      {plans.map((plan, index) => <fieldset key={index} className="studio-fieldset stack">
        <legend>Plan {index + 1}</legend>
        <label className="field">Name<input required maxLength={48} value={plan.name} onChange={(event) => changePlan(index, { name: event.target.value })}/></label>
        <label className="field">Price in ₹<input type="number" min={0} max={1_000_000} step="0.01" value={plan.price ?? ""} onChange={(event) => changePlan(index, { price: event.target.value ? Number(event.target.value) : null })}/></label>
        <label className="field">What’s included<textarea required maxLength={180} value={plan.caption} onChange={(event) => changePlan(index, { caption: event.target.value })}/></label>
        <label className="field field-check"><input type="checkbox" checked={Boolean(plan.popular)} onChange={(event) => changePlan(index, { popular: event.target.checked })}/> Recommended plan</label>
        <Button type="button" variant="ghost" disabled={plans.length === 1} onClick={() => setPlans((previous) => previous.filter((_, position) => position !== index))}>Remove plan</Button>
      </fieldset>)}
      <Button type="button" variant="ghost" disabled={plans.length >= 12} onClick={() => setPlans([...plans, { name: "", price: null, caption: "" }])}>Add plan</Button>
    </Card>
    <Button disabled={busy}>Publish site settings</Button>
    <Toast message={notice} error={error} />
  </form>;
}
