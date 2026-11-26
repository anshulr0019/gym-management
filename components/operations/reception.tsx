"use client";

import Link from "next/link";
import { useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ClickToChatWhatsApp } from "@/lib/operations/channels";
import { day, denominations, gymDate, label, money, row, stages, str, time, type Data, type Role } from "@/lib/operations/shared";
import { operationsAction, operationsRead } from "./client";
import { ActionPanel, OperationForm, reason, useOperationsToast, type Field } from "./forms";
import { Empty, Stat, Status, Table } from "./display";

const whatsapp = new ClickToChatWhatsApp();
export function Followups({ tasks, allowRefresh = false }: { tasks: Data[]; allowRefresh?: boolean }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<string[]>([]);
  const [undo, setUndo] = useState<string | null>(null);
  const [calling, setCalling] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const { show, toast } = useOperationsToast();
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 5000);
    return () => clearTimeout(timer);
  }, [undo]);

  async function update(id: string, outcome: string) {
    if (outcome !== "undo") setHidden(items => [...items, id]);
    try {
      await operationsAction("task.update", { id, outcome });
      if (outcome === "undo") setHidden(items => items.filter(item => item !== id));
      setUndo(outcome === "undo" ? null : id);
      router.refresh();
    } catch (error) {
      setHidden(items => items.filter(item => item !== id));
      show(error instanceof Error ? error.message : "Could not update task.", true);
    }
  }
  async function log(id: string, confirmed: boolean) {
    try {
      await operationsAction("task.message", { id, sent: confirmed });
      setSent(items => confirmed ? items.filter(item => item !== id) : [...items, id]);
      if (confirmed) show("WhatsApp send recorded.");
    } catch (error) { show(error instanceof Error ? error.message : "Could not record message.", true); }
  }
  return <div className="stack">
    {allowRefresh && <OperationForm action="task.generate" submit="Generate today’s tasks" kind="inline"
      success={result => <small role="status">{str(result.created)} new tasks</small>}/>}
    {!tasks.some(item => !hidden.includes(str(item.id))) && <Empty>No follow-ups due today.</Empty>}
    {tasks.filter(item => !hidden.includes(str(item.id))).map(task => {
      const id = str(task.id); const phone = str(task.phone);
      return <article key={id} className="card ops-record stack">
        <div className="ops-record-top"><div><small className="muted">{label(str(task.rule))}</small>
          <h3>{str(task.name) || str(row(task.context).equipment) || "Service task"}</h3></div><small>{day(task.due_on)}</small></div>
        <p>{str(task.message)}</p>
        <div className="ops-button-row">
          {phone && <><a className="button button--ghost" href={whatsapp.link(phone, str(task.message))}
            onClick={() => void log(id, false)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            <a className="button button--ghost" href={`tel:+${phone.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`} onClick={() => setCalling(id)}>Call</a></>}
          <button className="button button--ghost" onClick={() => void update(id, "snooze")}>Snooze</button>
          <button className="button button--accent" onClick={() => void update(id, "done")}>Mark done</button>
        </div>
        {sent.includes(id) && <button className="button button--ghost" onClick={() => void log(id, true)}>Confirm WhatsApp sent</button>}
        {calling === id && <label>Call outcome<select defaultValue="" onChange={event => {
          if (event.target.value) { void update(id, event.target.value); setCalling(""); }
        }}><option value="">Choose an outcome</option>
          {["connected", "no_answer", "will_renew", "not_interested"].map(outcome => <option key={outcome} value={outcome}>{label(outcome)}</option>)}</select></label>}
      </article>;
    })}
    {undo && <div className="ops-undo" role="status"><span>Task updated</span><button className="button button--ghost" onClick={() => void update(undo, "undo")}>Undo</button></div>}
    {toast}
  </div>;
}

export function TodayStats({ initial }: { initial: Data }) {
  const [data, setData] = useState(initial);
  useEffect(() => {
    setData(initial);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void operationsRead("today").then(value => setData(row(value))).catch(() => {});
    }, 30_000);
    return () => clearInterval(timer);
  }, [initial]);
  const collection = row(data.collection);
  const total = Object.values(collection).reduce<number>((sum, amount) => sum + Number(amount), 0);
  const recent = Array.isArray(data.recent) ? data.recent.map(row) : [];
  return <>
    <div className="ops-grid ops-today-grid">
      <Stat label="Collected today" value={money(total)} href="/studio/payments"/>
      <Stat label="Check-ins" value={str(data.checkins) || "0"} href="/studio/attendance"/>
      <Stat label="Active members" value={str(data.active) || "0"} href="/studio/members?status=active"/>
      <Stat label="Expiring in 7 days" value={str(data.expiring) || "0"} href="/studio/members?status=expiring"/>
      <Stat label="Expired in 30 days" value={str(data.expired) || "0"} href="/studio/members?status=expired"/>
      <Stat label="Outstanding dues" value={money(data.dues)} href="/studio/dues"/>
      <Stat label="New enquiries" value={str(data.leads) || "0"} href="/studio/leads"/>
      <Stat label="Follow-ups due" value={str(data.followups) || "0"} href="/studio/followups"/>
    </div>
    <div className="card ops-collection">{["cash", "upi", "card", "bank", "cheque"].map(mode =>
      <div key={mode}><small>{label(mode)}</small><strong>{money(collection[mode])}</strong></div>)}</div>
    <section className="stack"><div className="row between"><h2 className="subhead">Right now</h2><small className="muted">Last 2 hours</small></div>
      {recent.length ? <div className="ops-recent">{recent.map(item => <div key={str(item.id)} className="card">
        <span className="ops-avatar">{str(item.full_name).split(" ").slice(0, 2).map(word => word[0]).join("")}</span>
        <div><strong>{str(item.full_name)}</strong><small>{time(item.arrived_at)}</small></div>
      </div>)}</div> : <Empty>No check-ins in the last two hours.</Empty>}
    </section>
  </>;
}

export function CheckInForm() {
  return <OperationForm action="attendance.check" fields={[
    { key: "id", type: "member", required: true }, { key: "arrived_at", label: "Arrival date and time (IST)", type: "datetime-local" },
    { key: "reason", label: "Override reason (if needed)", type: "textarea" },
  ]} submit="Check in" success={result => <p className={`ops-inline-result ops-inline-result--${str(result.state)}`} role="status">
    <strong>{str(result.name)}</strong> {str(result.message)} {result.state !== "blocked" && result.days_left != null && `· ${str(result.days_left)} days left`}
  </p>}/>;
}

export function AttendanceList({ data }: { data: Data[] }) {
  return data.length ? <div className="stack">
    {data.map(item => <article className="ops-list-row card" key={str(item.id)}><div><strong>{str(item.full_name)}</strong>
      <p className="muted">{day(item.arrived_at)} · {time(item.arrived_at)} · {label(str(item.source))}</p>
      {!!item.override_reason && <small className="ops-caution">{str(item.override_reason)}</small>}</div>
      {item.left_at ? <small>Out {time(item.left_at)}</small> : <OperationForm action="attendance.checkout" initial={{ id: item.id }} kind="inline" submit="Check out"/>}
    </article>)}
  </div> : <Empty>No check-ins for these dates.</Empty>;
}

export function CashClosing({ cash, upi, role, date }: { cash: Data; upi: Data[]; role: Role; date: string }) {
  const closing = row(cash.closing);
  const [count, setCount] = useState<Record<string, string>>({});
  const counted = denominations.reduce((total, value) => total + value * Number(count[value] ?? 0) * 100, 0);
  const difference = counted - Number(cash.expected_paise);
  return <>
    <div className="ops-grid">
      <Stat label="Opening float" value={money(cash.opening_paise)}/><Stat label="Cash received" value={money(cash.cash_paise)}/>
      <Stat label="Cash expenses" value={money(cash.expenses_paise)}/><Stat label="Expected cash" value={money(cash.expected_paise)}/>
    </div>
    {closing.locked ? <div className="card stack">
      <div className="row between"><h2>Cash closed</h2><strong>{money(closing.counted_paise)}</strong></div>
      <p>Difference {money(Number(closing.counted_paise) - Number(closing.expected_paise))}</p>
      {!!closing.note && <p>{str(closing.note)}</p>}
      {role === "owner" && <OperationForm action="cash.reopen" initial={{ day: date }} fields={[reason]}
        submit="Review reopening" confirm="Unlock this date for cash corrections. The reopen is recorded in the audit log."/>}
    </div> : <div className="card stack">
      <h2>Count the till</h2><p className="muted">Enter the number of each note or coin.</p>
      <div className="ops-denominations">{denominations.map(value => <label key={value}>₹{value}
        <input type="number" inputMode="numeric" min="0" max="99999" step="1" value={count[value] ?? ""}
          onChange={event => setCount({ ...count, [value]: event.target.value })} placeholder="0"/></label>)}</div>
      <dl className="ops-breakdown"><dt>Counted</dt><dd>{money(counted)}</dd><dt>Difference</dt><dd className={difference ? "ops-caution" : ""}>{money(difference)}</dd></dl>
      <OperationForm action="cash.close" initial={{ day: date }} fields={[{ ...reason, required: difference !== 0 }]} shape={data => ({
        ...data, denominations: Object.fromEntries(denominations.map(value => [value, Number(count[value] || 0)])),
      })} confirm={`Lock cash for ${day(date)}. Counted ${money(counted)}. Difference ${money(difference)}.`} submit="Review cash closing"/>
    </div>}
    <section className="stack"><h2 className="subhead">UPI reconciliation</h2>
      {!upi.length && <Empty>No UPI receipts for this date.</Empty>}
      {upi.map(item => <article className="card ops-list-row" key={str(item.id)}><div>
        <strong>{str(item.who)} · {money(item.amount_paise)}</strong><p>{str(item.reference)} · {str(item.number)}</p></div>
        <OperationForm action="upi.reconcile" initial={{ id: item.id, matched: !item.reconciled_at }} kind="inline" submit={item.reconciled_at ? "Unmatch" : "Match"}/>
      </article>)}
    </section>
  </>;
}

const leadFields = (lead: Data, staff: Data[]): Field[] => [
  { key: "name", required: true, value: str(lead.name) }, { key: "phone", type: "tel", required: true, value: str(lead.phone) },
  { key: "source", label: "How they found us", choices: ["walk-in", "phone", "instagram", "referral", "other", "website"].map(value => [value, label(value)]),
    value: str(lead.source) || "walk-in", omitEmpty: true },
  { key: "stage", choices: stages.filter(value => value !== "joined" || lead.stage === "joined").map(value => [value, label(value)]),
    value: str(lead.stage) || "new", required: true },
  { key: "followup", label: "Next follow-up", type: "date", value: str(lead.next_followup_on) },
  { key: "trial_on", label: "Trial date", type: "date", value: str(lead.trial_on) },
  { key: "assigned_to", label: "Assigned staff", choices: staff.map(person => [str(person.id), str(person.name)]), value: str(lead.assigned_to) },
  { key: "lost_reason", label: "Lost reason", choices: ["price", "distance", "timing", "joined_elsewhere", "other"].map(value => [value, label(value)]), value: str(lead.lost_reason) },
];
export function LeadForm({ lead = {}, staff = [] }: { lead?: Data; staff?: Data[] }) {
  return <OperationForm action="lead.save" fields={leadFields(lead, staff)}
    initial={lead.id ? { id: lead.id } : {}} submit={lead.id ? "Save enquiry" : "Add enquiry"}/>;
}

export function LeadBoard({ data }: { data: Data[] }) {
  return <div className="ops-kanban" role="region" aria-label="Enquiry pipeline" tabIndex={0}>
    {stages.map(stage => {
      const leads = data.filter(lead => lead.stage === stage);
      return <section className="ops-kanban-column" key={stage}><div className="row between"><h2>{label(stage)}</h2><span>{leads.length}</span></div>
        {!leads.length && <Empty>No enquiries.</Empty>}
        {leads.map(lead => <Link className="card ops-kanban-card" href={`/studio/leads?id=${str(lead.id)}`} key={str(lead.id)}>
          <strong>{str(lead.name)}</strong><small>{label(str(lead.source))}</small>
          {!!lead.next_followup_on && <small>Follow up {day(lead.next_followup_on)}</small>}
        </Link>)}
      </section>;
    })}
  </div>;
}

export function LeadProfile({ item, staff }: { item: Data; staff: Data[] }) {
  return <div className="stack">
    <div className="ops-button-row">
      <a className="button button--ghost" href={whatsapp.link(str(item.phone), `Hi ${str(item.name)}, checking in from KD Fitness. When would you like to visit?`)}
        target="_blank" rel="noopener noreferrer">WhatsApp</a>
      <a className="button button--ghost" href={`tel:${str(item.phone).length === 10 ? "+91" : "+"}${str(item.phone)}`}>Call</a>
      <Status value={item.stage}/>
    </div>
    <ActionPanel title="Enquiry details" open><LeadForm lead={item} staff={staff}/></ActionPanel>
    {item.member_id ? <Link className="button button--accent" href={`/studio/members?id=${str(item.member_id)}`}>Open member</Link>
      : <ActionPanel title="Convert to member"><OperationForm action="lead.convert" initial={{ id: item.id }} fields={[
        { key: "full_name", label: "Full name", value: str(item.name), required: true }, { key: "phone", type: "tel", value: str(item.phone), required: true },
      ]} success={value => <Link className="button button--accent" href={`/studio/members?id=${str(value.id)}`}>Open new member</Link>}/></ActionPanel>}
    <ActionPanel title="Add a note"><OperationForm action="lead.note" initial={{ id: item.id }} fields={[{ ...reason, label: "Note" }]}/></ActionPanel>
    <Table data={Array.isArray(item.events) ? item.events.map(row) : []} columns={["created_at", "kind", "note"]}/>
  </div>;
}

export function ReminderTemplates({ templates }: { templates: Data[] }) {
  return (
    <ActionPanel title="Reminder templates"><p className="muted">Available fields include {"{name}, {days}, {amount}, {plan}, {expiry}, {gym}"}.</p>
      {templates.map(template => <OperationForm key={str(template.rule)} action="template.save" initial={{ rule: template.rule }}
        fields={[{ key: "body", label: label(str(template.rule)), type: "textarea", value: str(template.body), required: true, max: 1000 }]}/>)}
    </ActionPanel>
  );
}
