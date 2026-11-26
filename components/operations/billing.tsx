"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { ActionPanel, memberField, OperationForm, reason, type Choice, type Field } from "./forms";
import { day, gymDate, label, money, previousDay, row, rows, str, upiLink, type Data, type Role } from "@/lib/operations/shared";
import { ClickToChatWhatsApp } from "@/lib/operations/channels";
import { ImageUpload, SignaturePad } from "./images";
import { tenderFields } from "@/lib/operations/fields";
import { operationsAction } from "./client";
import { AttendanceCalendar, Empty, MemberStrip, Status, Table } from "./display";

export const toChoices = (items: Data[], name = "name"): Choice[] => items.map(item => [str(item.id), str(item[name])]);
const rupees = (value: unknown) => value == null ? undefined : Number(value) / 100;
const fields = (keys: string[], item: Data): Field[] => keys.map(key => ({ key, value: str(item[key]) }));
const whatsapp = new ClickToChatWhatsApp();

export function PersonForm({ item = {}, coaches = [], edit = false }: { item?: Data; coaches?: Data[]; edit?: boolean }) {
  const router = useRouter();
  const [health, setHealth] = useState(row(item.health));
  const questions: Choice[] = [["injury", "Injury or movement restriction"], ["bp", "High blood pressure"],
    ["diabetes", "Diabetes"], ["heart", "Heart condition"]];
  const profile: Field[] = [
    { key: "full_name", label: "Full name", value: str(item.full_name), required: true, max: 100 },
    { key: "phone", label: "Mobile number", type: "tel", value: str(item.phone), required: true },
    { key: "email", type: "email", value: str(item.email) },
    { key: "gender", choices: [["woman", "Woman"], ["man", "Man"], ["nonbinary", "Nonbinary"], ["undisclosed", "Prefer not to say"]], value: str(item.gender) },
    { key: "dob", type: "date", value: str(item.dob) }, { key: "joined_on", type: "date", value: str(item.joined_on) || gymDate() },
    ...fields(["address", "emergency_name", "emergency_phone", "goal", "source"], item),
    { key: "trainer_id", label: "Assigned trainer", choices: toChoices(coaches), value: str(item.trainer_id) },
    { key: "referred_by", label: "Referring member UUID", type: "uuid", value: str(item.referred_by) },
    { key: "tags", value: Array.isArray(item.tags) ? item.tags.join(", ") : "", help: "Separate tags with commas." },
    { key: "notes", label: "Staff notes", type: "textarea", value: str(item.notes) },
  ];
  return <OperationForm action="member.save" initial={edit ? { id: item.id } : {}} fields={profile.slice(0, 2)} advanced={profile.slice(2)} submit={edit ? "Save details" : "Add member"}
    shape={data => ({ ...data, tags: str(data.tags).split(",").map(value => value.trim()).filter(Boolean), health })}
    advancedExtra={<details className="ops-inline-details"><summary>Health declaration</summary><fieldset className="stack">
      {questions.map(([key, text]) => <label className="row" key={key}><input type="checkbox" checked={health[key] === true}
        onChange={event => setHealth({ ...health, [key]: event.target.checked })}/>{text}</label>)}
      <label>Health notes<textarea value={str(health.notes)} onChange={event => setHealth({ ...health, notes: event.target.value })}/></label>
    </fieldset></details>}
    success={value => <div className="row ops-button-row"><Link className="button button--ghost" href={`/studio/members?id=${str(value.id)}`}>Open {str(value.member_code)}</Link>
      {!edit && <button type="button" className="button button--accent" onClick={() => router.push(`/studio/payments?member_id=${str(value.id)}&do=sell`)}>Sell a plan</button>}</div>}/>;
}

export function PlanForm({ plan = {}, gst = false }: { plan?: Data; gst?: boolean }) {
  return <OperationForm action="plan.save" initial={plan.id ? { id: plan.id, ...(!gst && {
      tax_code: plan.tax_code, tax_bps: plan.tax_bps, supply_state: plan.supply_state, gst_applicable: plan.gst_applicable,
    }) } : {}} fields={[
    { key: "name", required: true, value: str(plan.name) },
    { key: "kind", choices: [["base", "Membership"], ["addon", "Add-on"]], value: str(plan.kind) || "base", required: true },
    { key: "duration_unit", label: "Duration unit", choices: [["days", "Days"], ["months", "Months"]], value: str(plan.duration_unit) || "months", required: true },
    { key: "duration", type: "number", value: Number(plan.duration ?? 1), required: true, min: 1 },
    { key: "price_paise", label: "Price (₹)", type: "money", value: rupees(plan.price_paise), required: true },
    { key: "admission_paise", label: "Admission fee (₹)", type: "money", value: rupees(plan.admission_paise) ?? 0 },
    { key: "access_from", label: "Access starts at", type: "time", value: str(plan.access_from) },
    { key: "access_to", label: "Access ends at", type: "time", value: str(plan.access_to) },
    { key: "max_freezes", type: "number", value: Number(plan.max_freezes ?? 0), min: 0 },
    { key: "max_freeze_days", type: "number", value: Number(plan.max_freeze_days ?? 0), min: 0 },
    { key: "pt_sessions", type: "number", value: Number(plan.pt_sessions ?? 0), min: 0 },
    { key: "capacity", label: "People on the plan", type: "number", value: Number(plan.capacity ?? 1), min: 1, max: 4 },
    ...(gst ? ([{ key: "tax_code", label: "SAC or HSN", value: str(plan.tax_code) },
    { key: "tax_bps", label: "Plan GST rate (%)", type: "percent", value: rupees(plan.tax_bps), max: 100 },
    { key: "supply_state", label: "Place of supply (override)", value: str(plan.supply_state) },
    { key: "gst_applicable", label: "GST applies when enabled", type: "boolean", value: plan.gst_applicable !== false }] satisfies Field[]) : []),
    { key: "active", label: "Available for sale", type: "boolean", value: plan.active !== false },
  ]}/>;
}

export function SellForm({ plans, memberId, planId, mode = "sell", role, cfg, discounts = [] }: {
  plans: Data[]; memberId?: string; planId?: string; mode?: string; role: Role; cfg: Data; discounts?: Data[];
}) {
  const family: Field[] = [1, 2, 3].map(index => ({ key: `family${index}`, label: `Additional member ${index}`, type: "member" }));
  const available = plans.filter(plan => plan.active !== false && (mode === "sell" || plan.kind === "base"));
  const [details, setDetails] = useState(false);
  return <OperationForm action={`membership.${mode}`} initial={memberId ? { member_id: memberId } : {}}
    fields={[
      ...(memberId ? [] : [memberField]), { key: "plan_id", label: "Plan", value: available.some(plan => plan.id === planId) ? planId : undefined, choices: available.map(plan => [str(plan.id), `${str(plan.name)} · ${money(plan.price_paise)}`]), required: true },
      { key: "paid_paise", label: "Received (₹)", type: "money", help: "Enter an amount for a partial payment." },
      { key: "settle_full", label: "Collect the full total if amount is blank", type: "boolean", value: mode === "renew" },
      ...tenderFields, { key: "promised_by", label: "Balance promised by", type: "date" },
      ...(details ? [
        ...(mode === "sell" ? [{ key: "start_on", label: "Start date", type: "date" } as Field] : []),
        { key: "discount_bps", label: "Discount (%)", type: "percent", max: 100 },
        { key: "discount_paise", label: "Or discount amount (₹)", type: "money" },
        { key: "reason", label: "Discount or waiver reason", type: "textarea" },
        { key: "approval_id", label: "Approved discount", choices: discounts.filter(item => item.state === "approved").map(item => [str(item.id), `${str(item.full_name)} · ${money(item.amount_paise)}`]) },
        ...(role !== "front_desk" ? [{ key: "waive_admission", label: "Waive admission fee", type: "boolean" } as Field] : []),
        ...family,
      ] satisfies Field[] : []),
    ]}
    extra={<button type="button" className="text-link ops-plain-button" onClick={() => setDetails(!details)} aria-expanded={details}>{details ? "Hide extras" : mode === "sell" ? "Start date, discount or family" : "Discount or family"}</button>}
    shape={data => {
      const { family1, family2, family3, ...rest } = data;
      return { ...rest, family: [family1, family2, family3].filter(Boolean) };
    }}
    quote submit="Review sale" success={value => <ReceiptActions invoice={value} cfg={cfg}/>} />;
}

export function ReceiptActions({ invoice, phone, cfg = {} }: { invoice: Data; phone?: string; cfg?: Data }) {
  const [share, setShare] = useState("");
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = str(invoice.id);
  const pay = Number(invoice.due_paise) > 0 && cfg.upi ? upiLink(str(cfg.upi), str(cfg.gym), Number(invoice.due_paise), str(invoice.number)) : "";
  async function shareReceipt() {
    setBusy(true); setError("");
    try { setShare(str((await operationsAction("receipt.share", { id })).url)); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to create the link."); }
    finally { setBusy(false); }
  }
  return <div className="stack ops-receipt">
    <div className="ops-button-row">
      <a className="button button--ghost" href={`/api/operations/receipt/${id}`} target="_blank" rel="noopener noreferrer">A4 receipt</a>
      <a className="button button--ghost" href={`/api/operations/receipt/${id}?size=thermal`} target="_blank" rel="noopener noreferrer">80 mm receipt</a>
      <button className="button button--ghost" disabled={busy} onClick={() => void shareReceipt()}>Create share link</button>
      {pay && <><a className="button button--ghost" href={pay}>Open UPI</a><button className="button button--ghost"
        onClick={() => qr ? setQr("") : void QRCode.toDataURL(pay, { width: 240, margin: 2 }).then(setQr).catch(() => setError("UPI QR unavailable."))}>{qr ? "Hide UPI QR" : "UPI QR"}</button></>}
    </div>
    {qr && <img className="ops-qr" src={qr} width={240} height={240} alt="Scan the exact UPI balance"/>}
    {share && <div className="stack"><label>Receipt link, valid for 3 days<input readOnly value={share} onFocus={event => event.currentTarget.select()}/></label>
      {phone && <a href={whatsapp.link(phone, `Here is your KD Fitness receipt ${str(invoice.number)}. ${share}`)} target="_blank"
        rel="noopener noreferrer" className="button button--accent">Share on WhatsApp</a>}</div>}
    {error && <p className="notice" role="alert">{error}</p>}
  </div>;
}

export function InvoiceCards({ data, cfg, role, collect = false, allowVoid = true }: { data: Data[]; cfg: Data; role: Role; collect?: boolean; allowVoid?: boolean }) {
  return data.length ? <div className="stack">{data.map(invoice => <article className="card ops-record stack" key={str(invoice.id)}>
    <div className="ops-record-top"><div><small className="muted">{str(invoice.number)} · {day(invoice.issued_on)}</small>
      <h3>{str(invoice.who)}</h3><p>{str(invoice.item)}</p></div><div className="ops-amount">
        <strong>{money(invoice.total_paise)}</strong>{invoice.voided_at ? <Status value="void"/> : Number(invoice.due_paise) > 0 && <small>Due {money(invoice.due_paise)}</small>}
      </div></div>
    {!!invoice.promised_by && Number(invoice.due_paise) > 0 && <p className={str(invoice.promised_by) < gymDate() ? "ops-caution" : "muted"}>Promised by {day(invoice.promised_by)}</p>}
    {collect && Number(invoice.due_paise) > 0 && !invoice.voided_at && <div className="ops-button-row">
      <a className="button button--ghost" target="_blank" rel="noopener noreferrer" href={whatsapp.link(str(invoice.phone), `Hi ${str(invoice.who)}, ${money(invoice.due_paise)} is due on your KD Fitness membership. Can you clear it this week?`)}>WhatsApp reminder</a>
    </div>}
    <details className="ops-inline-details"><summary>{collect ? "Record payment or open receipt" : "Receipt and balance"}</summary>
      {Number(invoice.due_paise) > 0 && !invoice.voided_at && <OperationForm action="payment.collect" initial={{ id: invoice.id }}
        fields={[{ key: "amount_paise", label: "Amount received (₹)", type: "money", required: true, value: Number(invoice.due_paise) / 100 }, ...tenderFields]}
        confirm={`Record a payment for ${str(invoice.who)} on ${str(invoice.number)}.`} submit="Review payment"/>}
      <ReceiptActions invoice={invoice} phone={str(invoice.phone)} cfg={cfg}/>
      {allowVoid && role !== "front_desk" && !invoice.voided_at && <ActionPanel title="Void invoice">
        <OperationForm action="invoice.void" initial={{ id: invoice.id }} fields={[reason]} confirm={`Void ${str(invoice.number)}. Its number stays in the register.`} kind="danger" submit="Review void"/>
      </ActionPanel>}
    </details>
  </article>)}</div> : <Empty>{collect ? "No outstanding balances." : "No invoices in this view."}</Empty>;
}

export function MemberRoster({ data, offset, filters, role, active, compact }: { data: Data[]; offset: number; filters: Record<string, string>; role: Role; active?: string; compact?: boolean }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const bulk = data.filter(item => selected.includes(str(item.id)));
  const current = bulk[index];
  const page = (n: number) => `/studio/members?${new URLSearchParams({ ...filters, offset: String(n) })}`;
  function toggle(id: string) { setSelected(selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id]); setIndex(-1); }
  return <div className="stack">
    <div className="row between">
      <p className="muted">{data.length ? `${offset + 1}–${offset + data.length}` : "0"} members shown</p>
      {!compact && ["owner", "manager"].includes(role) && <a className="button button--ghost" href={`/api/operations/export?${new URLSearchParams({ ...filters, section: "members" })}`}>Export CSV</a>}
    </div>
    {!data.length && <Empty>No members match. Search by name or the last 4 digits of a mobile number.</Empty>}
    {bulk.length > 0 && <div className="card stack"><p>{bulk.length} selected</p>
      {!current ? <button className="button button--ghost" onClick={() => setIndex(0)}>Start WhatsApp follow-ups</button>
        : <div className="row ops-button-row"><a className="button button--accent" href={whatsapp.link(str(current.phone), `Hi ${str(current.full_name)}, checking in from KD Fitness.`)} target="_blank" rel="noopener noreferrer">Open chat · {str(current.full_name)}</a>
          <button className="button button--ghost" onClick={() => setIndex(index + 1)} disabled={index >= bulk.length - 1}>Next ({index + 1}/{bulk.length})</button></div>}
    </div>}
    <div className={`ops-roster${compact ? " ops-roster-compact" : ""}`}>
      {data.map(item => <article className="ops-roster-row" key={str(item.id)} data-active={item.id === active}>
        {!compact && role !== "trainer" && <input aria-label={`Select ${str(item.full_name)}`} type="checkbox" checked={selected.includes(str(item.id))} onChange={() => toggle(str(item.id))}/>}
        <Link className="ops-roster-name" aria-current={item.id === active ? "page" : undefined} href={`/studio/members?${new URLSearchParams({ ...filters, offset: String(offset), id: str(item.id) })}`}><strong>{str(item.full_name)}</strong>
          <small>{str(item.member_code)} · {str(item.phone)}</small></Link>
        <div><Status value={item.status}/>{item.plan_name != null && <small>{str(item.plan_name)}</small>}</div>
        {Number(item.due_paise) > 0 && <small className="ops-caution ops-amount">{money(item.due_paise)} due</small>}
      </article>)}
    </div>
    <div className="row between">{offset > 0 ? <Link className="button button--ghost" href={page(Math.max(0, offset - 30))}>Previous</Link> : <span/>}
      {data.length === 30 && <Link className="button button--ghost" href={page(offset + 30)}>Next</Link>}</div>
  </div>;
}

export function MemberProfile({ member, coaches, role, cfg, attendance }: { member: Data; coaches: Data[]; role: Role; cfg: Data; attendance: Data[] }) {
  const [tab, setTab] = useState("Overview");
  const tabs = role === "trainer" ? ["Overview", "PT", "Plans", "Measurements"] : ["Overview", "Payments", "Attendance", "PT", "Plans", "Measurements", "Documents", "Activity"];
  const id = str(member.id);
  return <div className="stack">
    <nav className="ops-chips" aria-label="Member profile tabs">{tabs.map(title =>
      <button type="button" key={title} className="ops-chip" aria-pressed={tab === title} onClick={() => setTab(title)}>{title}</button>)}</nav>
    {tab === "Overview" && <>
      <MemberStrip data={member}/>
      <div className="ops-button-row"><a className="button button--ghost" href={`tel:${str(member.phone)}`}>Call {str(member.phone)}</a>
        {role !== "trainer" && <Link className="button button--accent" href={`/studio/payments?do=renew&member_id=${id}&plan_id=${str(member.plan_id)}`}>Renew membership</Link>}</div>
      {attendance[0] && <p className="muted">Last visit {day(attendance[0].arrived_at)}</p>}
      {role !== "trainer" && <ActionPanel title="Edit member details"><PersonForm item={member} edit coaches={coaches}/></ActionPanel>}
      {!!member.membership_id && role !== "trainer" && (role === "owner" || rows(member.memberships).some(item => item.id === member.membership_id && Number(item.max_freezes) > 0 && Number(item.max_freeze_days) >= Number(cfg.freeze_min_days ?? 7))) && <ActionPanel title="Freeze membership">
        <OperationForm action="membership.freeze" initial={{ id: member.membership_id }} fields={[
          { key: "start_on", label: "First frozen day", type: "date", value: gymDate(), required: true },
          { key: "end_on", label: "Return date", type: "date", required: true }, reason,
          ...(role === "owner" ? [{ key: "override", label: "Override plan allowance", type: "boolean" } as Field] : []),
        ]} confirm="Pause access for the selected dates and extend the membership by the same number of days."/>
      </ActionPanel>}
      {role === "owner" && !!member.membership_id && <ActionPanel title={cfg.transfers_enabled === true ? "Transfer or cancel membership" : "Cancel membership"}>
        {cfg.transfers_enabled === true && <OperationForm action="membership.transfer" title="Transfer membership" initial={{ id: member.membership_id }}
          fields={[memberField, { key: "amount_paise", label: "Transfer fee (₹)", type: "money" }, ...tenderFields, reason]}
          confirm="Move access for the rest of this term to the selected member and record any transfer fee."/>}
        <OperationForm action="membership.cancel" title="Cancel membership" initial={{ id: member.membership_id }}
          fields={[reason]} confirm="End access for this membership and everyone sharing it." kind="danger"/>
      </ActionPanel>}
      {role !== "trainer" && role !== "front_desk" && <ActionPanel title={member.archived_at ? "Restore member" : "Archive member"}>
        <OperationForm action="member.archive" initial={{ id, restore: Boolean(member.archived_at) }} fields={[reason]} kind="danger"
          confirm={member.archived_at ? "Restore this member record." : "Archive this member and remove their reception access."}/>
      </ActionPanel>}
    </>}
    {tab === "Payments" && <InvoiceCards data={rows(member.invoices)} role={role} cfg={cfg} collect/>}
    {tab === "Attendance" && <><AttendanceCalendar records={attendance}/><Table data={attendance} columns={["arrived_at", "left_at", "source", "override_reason"]}/></>}
    {tab === "PT" && <Link className="button button--ghost" href={`/studio/pt?id=${id}`}>Open personal training</Link>}
    {tab === "Plans" && <><Table data={rows(member.memberships).map(item => ({ ...item, valid_until: previousDay(item.end_on) }))}
      columns={["plan_name","start_on","valid_until","kind"]}/>{role !== "front_desk" && <Link className="button button--ghost" href={`/studio/programs?id=${id}`}>Open assigned workouts and diet</Link>}</>}
    {tab === "Measurements" && (role === "front_desk" ? <Empty>Measurements are managed by the coaching team.</Empty>
      : <Link className="button button--ghost" href={`/studio/measurements?id=${id}`}>Open measurements</Link>)}
    {tab === "Documents" && <>
      <ActionPanel title="Member photo"><ImageUpload id={id} purpose="ops_photo" label="Member photo" current={str(member.photo_key)}/></ActionPanel>
      <ActionPanel title="Health declaration signature"><SignaturePad id={id} current={str(member.signature_key)}/></ActionPanel>
      <OperationForm action="member.link_code" initial={{ id }} submit="Create one-time app link code"
        success={result => <p className="ops-secret" role="status">Link code <strong>{str(result.code)}</strong> · expires in 30 minutes</p>}/>
      {role === "owner" && <ActionPanel title="Static check-in card"><StaticQr memberId={id}/></ActionPanel>}
    </>}
    {tab === "Activity" && <Table data={rows(member.activity)} columns={["created_at", "action", "reason"]}/>}
  </div>;
}

function StaticQr({ memberId }: { memberId: string }) {
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  return <><OperationForm action="qr.static" initial={{ id: memberId }} confirm="Issue a new static card. Any old card will stop working."
    success={result => <button className="button button--accent" onClick={() => void QRCode.toDataURL(str(result.token), { width: 260 }).then(setQr).catch(() => setError("Could not render QR."))}>Show printable QR</button>}/>
    {qr && <a href={qr} download="kd-fitness-check-in-card.png"><img className="ops-qr" src={qr} width={260} height={260} alt="Download static member check-in QR"/></a>}
    {error && <p role="alert">{error}</p>}
    <OperationForm action="qr.revoke" initial={{ id: memberId }} confirm="Revoke the current static check-in card."
      kind="danger" success={() => <p>Static card revoked.</p>}/>
  </>;
}

export function MemberFilter({ filters, coaches, plans }: { filters: Record<string, string>; coaches: Data[]; plans: Data[] }) {
  const statuses = ["active", "expiring", "expired", "dues", "frozen", "archived"];
  return <div className="stack"><nav className="ops-chips" aria-label="Membership status">
    {["", ...statuses].map(status => {
      const search = new URLSearchParams(filters); if (status) search.set("status", status); else search.delete("status");
      return <Link className="ops-chip" key={status} aria-current={(filters.status ?? "") === status ? "page" : undefined} href={`/studio/members?${search}`}>{status ? label(status) : "All members"}</Link>;
    })}</nav>
    <details className="ops-inline-details"><summary>Trainer, plan and joining dates</summary>
      <form className="ops-fields">
        {filters.q && <input type="hidden" name="q" value={filters.q}/>}
        {filters.status && <input type="hidden" name="status" value={filters.status}/>}
        <label>Trainer<select name="trainer" defaultValue={filters.trainer}><option value="">All trainers</option>
          {coaches.map(item => <option key={str(item.id)} value={str(item.id)}>{str(item.name)}</option>)}</select></label>
        {!!plans.length && <label>Plan<select name="plan" defaultValue={filters.plan}><option value="">All plans</option>
          {plans.map(item => <option key={str(item.id)} value={str(item.id)}>{str(item.name)}</option>)}</select></label>}
        <label>Gender<select name="gender" defaultValue={filters.gender}><option value="">Any</option>
          <option value="woman">Woman</option><option value="man">Man</option><option value="nonbinary">Nonbinary</option></select></label>
        <label>Source<select name="source" defaultValue={filters.source}><option value="">All sources</option><option value="register">Paper register</option></select></label>
        <label>Joined from<input name="from" type="date" defaultValue={filters.from}/></label>
        <label>Joined to<input name="to" type="date" defaultValue={filters.to}/></label>
        <label>Sort<select name="sort" defaultValue={filters.sort}><option value="">Name</option><option value="recent">Newest joiners</option></select></label>
        <button className="button button--ghost">Apply filters</button>
      </form>
    </details></div>;
}

export function SettingsForm({ cfg }: { cfg: Data }) {
  const [registered, setRegistered] = useState(cfg.gst_enabled === true);
  const gstFields: Field[] = [
    { key: "gst_legal_name", label: "Registered legal name", value: str(cfg.gst_legal_name), required: true },
    { key: "gstin", label: "GSTIN", value: str(cfg.gstin), required: true, max: 15 },
    { key: "state", label: "Registered state", value: str(cfg.state), required: true },
    { key: "sac", label: "SAC", value: str(cfg.sac), required: true, max: 6 },
    { key: "gst_bps", label: "GST rate (%)", type: "percent", value: rupees(cfg.gst_bps), required: true, max: 100 },
    { key: "inclusive", label: "Prices include GST", type: "boolean", value: cfg.inclusive === true },
  ];
  return <OperationForm action="settings.save" initial={{ gst_enabled: registered }} fields={[
    ...fields(["gym", "address", "phone", "upi"], cfg),
    { key: "discount_bps", label: "Front desk discount limit (%)", type: "percent", value: rupees(cfg.discount_bps), max: 100 },
    { key: "discount_max_paise", label: "Front desk discount limit (₹)", type: "money", value: rupees(cfg.discount_max_paise) },
    { key: "freeze_min_days", label: "Minimum days per freeze", type: "number", value: Number(cfg.freeze_min_days ?? 7), min: 1, max: 365, required: true },
    { key: "grace_days", label: "Check-in grace days after expiry", type: "number", value: Number(cfg.grace_days), min: 0, max: 7, required: true },
    { key: "backdate_renewals", label: "Start late renewals from the expiry date", type: "boolean", value: cfg.backdate_renewals === true },
    { key: "transfers_enabled", label: "Allow membership transfers", type: "boolean", value: cfg.transfers_enabled === true },
    { key: "opening_paise", label: "Opening cash float (₹)", type: "money", value: rupees(cfg.opening_paise) },
    { key: "gate_community", label: "Require an active gym plan to publish community posts", type: "boolean", value: cfg.gate_community === true },
    ...(registered ? gstFields : []),
  ]} before={<div className="stack ops-gst-switch"><label className="row"><input type="checkbox" checked={registered} onChange={event => setRegistered(event.target.checked)}/> We are GST registered</label>
    {registered && <small className="muted">GST applies to eligible invoices issued after saving. Earlier receipts retain their original details.</small>}
    {registered && cfg.gst_enabled_at != null && <small>Enabled {day(cfg.gst_enabled_at)}</small>}</div>}
    confirm="Save the gym settings. New receipts will use these details."/>;
}
