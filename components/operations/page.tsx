import Link from "next/link";
import { z } from "zod";
import { HttpError } from "@/lib/http";
import { tenderFields } from "@/lib/operations/fields";
import { readOperations, studioActor } from "@/lib/operations/server";
import { day, gymDate, label, money, row, rows, stages, str, ui, type Data, type Role, type Section } from "@/lib/operations/shared";
import { ActionPanel, OperationForm, reason } from "./forms";
import { InvoiceCards, MemberFilter, MemberProfile, MemberRoster, PersonForm, PlanForm, SellForm, SettingsForm } from "./billing";
import { AttendanceList, CashClosing, CheckInForm, ReminderTemplates, Followups, LeadBoard, LeadForm, LeadProfile, TodayStats } from "./reception";
import { DateRange, Empty, PageTitle, Status, Table } from "./display";
import { MeasurementPanel, ProgramPanel, PTPanel, Requests, StaffCards } from "./training";
import { EquipmentPanel, ExpensePanel, ReportPanel, StockPanel } from "./assets";
import { RosterImport } from "./import";
import { MigrationChecklist, RegisterEntry } from "./register";
import { ReceptionScreen } from "./reception-screen";

const uuid = (value: unknown) => z.uuid().safeParse(value).data;
const date = (value: unknown) => z.iso.date().safeParse(value).data;
const read = readOperations;
const list = async (section: string, filters?: Data) => rows(await read(section, filters));
const single = async (section: string, filters?: Data) => row(await read(section, filters));

export async function OperationsPage({ section, role, query }: { section: Section; role: Role; query: Data }) {
  try { return await content(section, role, query); }
  catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return <div className="stack"><PageTitle title={ui.title[section]}/><p className="notice" role="alert">{error.message}</p></div>;
  }
}

async function content(section: Section, role: Role, query: Data) {
  const id = uuid(query.id);
  const memberId = uuid(query.member_id);
  const today = gymDate();
  const from = date(query.from);
  const to = date(query.to);
  const shortcut = str(query.do);
  const owner = role === "owner";
  const search = str(query.q).trim().slice(0, 100);
  const offset = Math.min(5000, Math.max(0, Math.floor(Number(query.offset) || 0)));
  const next = (length: number, limit: number) => <div className="row between">
    {offset > 0 ? <Link className="button button--ghost" href={`/studio/${section}?${new URLSearchParams({ q: search, offset: String(Math.max(0, offset - limit)) })}`}>Previous</Link> : <span/>}
    {length === limit && <Link className="button button--ghost" href={`/studio/${section}?${new URLSearchParams({ q: search, offset: String(offset + limit) })}`}>Next</Link>}
  </div>;
  const page = (children: React.ReactNode, detail?: string, actions?: React.ReactNode) =>
    <div className="stack ops-section"><PageTitle title={ui.title[section]} detail={detail}>{actions}</PageTitle>{children}</div>;

  const memberFilters = Object.fromEntries(Object.entries({
    q: search, status: str(query.status), trainer: uuid(query.trainer), plan: uuid(query.plan), gender: str(query.gender),
    source: str(query.source), from, to, sort: str(query.sort),
  }).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""));

  switch (section) {
    case "reception": {
      const { user } = await studioActor();
      const alerts = await list("reception_events", { since: new Date(Date.now() - 86_400_000).toISOString(), blocked: true });
      return <ReceptionScreen actor={user.id} alerts={alerts.reverse().slice(0, 8)}/>;
    }
    case "register": {
      const [plans, entries] = await Promise.all([list("plans"), list("register_entries", { offset })]);
      return page(<RegisterEntry key={offset} plans={plans.filter(plan => plan.active === true && plan.kind === "base")} initial={entries} offset={offset}/>,
        "Opening balances from your paper register");
    }
    case "today": {
      const [data, tasks] = await Promise.all([single("today"), list("followups", { limit: 6 })]);
      return page(<>{data.migration_dismissed === false && <MigrationChecklist role={role}/>}<TodayStats initial={data}/><section className="stack">
        <div className="row between"><h2 className="subhead">Follow up today</h2><Link className="text-link" href="/studio/followups">View all</Link></div>
        <Followups tasks={tasks}/></section>{data.closing != null && <Link className="card ops-list-row" href="/studio/cash"><strong>Cash closed</strong>
          <span>{money(row(data.closing).counted_paise)} counted</span></Link>}</>, `${day(data.date)} · IST`);
    }
    case "members": {
      const coachesPromise = list("coaches");
      if (id) {
        const [member, coaches, cfg, attendance, nearby] = await Promise.all([
          single("member", { id }), coachesPromise, role === "trainer" ? {} : single("upi"), role === "trainer" ? [] : list("attendance", { id, limit: 70 }),
          list("members", { ...memberFilters, offset, limit: 30 }),
        ]);
        const allMembers = `/studio/members?${new URLSearchParams({ ...memberFilters, offset: String(offset) })}`;
        return <div className="ops-member-workspace">
          <aside className="ops-member-list-pane"><Link href={allMembers} className="text-link">Member roster</Link>
            <MemberRoster data={nearby} role={role} filters={memberFilters} offset={offset} active={id} compact/>
          </aside>
          <section className="stack ops-section ops-member-detail-pane" aria-label="Member details">
            <PageTitle title={str(member.full_name)} detail={str(member.member_code)}>
              <Link href={allMembers} className="button button--ghost">All members</Link>
            </PageTitle>
            <MemberProfile key={id} member={member} coaches={coaches} role={role} cfg={cfg} attendance={attendance}/>
          </section>
        </div>;
      }
      const filters = memberFilters;
      const [data, coaches, plans] = await Promise.all([list("members", { ...filters, offset, limit: 30 }), coachesPromise, role === "trainer" ? [] : list("plans")]);
      return page(<>{role !== "trainer" && <ActionPanel title="New member" open={shortcut === "new"}><PersonForm coaches={coaches}/></ActionPanel>}
        <MemberFilter filters={filters} coaches={coaches} plans={plans}/><MemberRoster key={JSON.stringify(filters) + offset} data={data} filters={filters} offset={offset} role={role}/>
        {role !== "trainer" && <ActionPanel title="Member requests"><Requests items={await list("member_requests")}/></ActionPanel>}</>);
    }
    case "plans": {
      const [plans, discounts, tax] = await Promise.all([list("plans"), list("discounts"), owner ? single("billing_flags") : ({} as Data)]);
      return page(<>{owner && <ActionPanel title="Create a plan"><PlanForm gst={tax.gst_enabled === true}/></ActionPanel>}
        <div className="ops-grid">
          {plans.map(plan => <article className="card ops-record stack" key={str(plan.id)}>
            <div className="ops-record-top"><div><small className="muted">{plan.kind === "addon" ? "Add-on" : Number(plan.capacity) > 1 ? "Family" : "Base plan"}</small>
              <h3>{str(plan.name)}</h3></div><strong>{money(plan.price_paise)}</strong></div>
            <p>{str(plan.duration)} {label(str(plan.duration_unit)).toLowerCase()} · {plan.access_from ? `${str(plan.access_from).slice(0, 5)}–${str(plan.access_to).slice(0, 5)} IST` : "All gym hours"}</p>
            {plan.active === false && <small>Hidden from new sales</small>}
            {owner && <ActionPanel title="Edit plan"><PlanForm plan={plan} gst={tax.gst_enabled === true}/></ActionPanel>}
          </article>)}
        </div>{!plans.length && <Empty>Create a plan to sell the first membership.</Empty>}
        <ActionPanel title="Discount approvals">
          <OperationForm action="discount.request" fields={[
            { key: "member_id", type: "member", required: true }, { key: "plan_id", label: "Plan", choices: plans.map(item => [str(item.id), str(item.name)]), required: true },
            { key: "discount_paise", label: "Discount amount (₹)", type: "money", required: true }, reason,
          ]} submit="Request approval"/>
          {discounts.map(item => <div className="card stack" key={str(item.id)}>
            <div><strong>{str(item.full_name)} · {str(item.plan_name)}</strong><p>{money(item.amount_paise)} · {label(str(item.state))}</p></div><p>{str(item.reason)}</p>
            {owner && item.state === "open" && <div className="ops-button-row">
              <OperationForm action="discount.decide" initial={{ id: item.id, approve: true }} confirm="Approve this exact discount for the requesting staff member." submit="Approve"/>
              <OperationForm action="discount.decide" initial={{ id: item.id, approve: false }} confirm="Decline this request." submit="Decline" kind="inline"/>
            </div>}
          </div>)}
        </ActionPanel></>);
    }
    case "payments":
    case "dues": {
      const [invoices, cfg, plans, payments, pending, discounts, review] = await Promise.all([
        list(section === "payments" ? "invoices" : "dues", { id: memberId, limit: 20, offset }),
        single("upi"), section === "payments" ? list("plans") : [],
        section === "payments" ? list("payments", { id: memberId, limit: 30 }) : [],
        section === "payments" ? list("pending") : [], section === "payments" ? list("discounts") : [],
        owner && section === "payments" ? list("provider_review") : [],
      ]);
      if (section === "dues") return page(<><InvoiceCards data={invoices} cfg={cfg} role={role} collect/>{next(invoices.length, 20)}</>);
      const sell = (mode: string) => <SellForm plans={plans} memberId={memberId} planId={uuid(query.plan_id)} mode={mode} role={role} cfg={cfg} discounts={discounts}/>;
      return page(<>
        <div className="ops-stack-row">
          <ActionPanel title="Sell membership or add-on" open={shortcut === "sell" || shortcut === "collect"}>{sell("sell")}</ActionPanel>
          <ActionPanel title="Renew membership" open={shortcut === "renew"}>{sell("renew")}</ActionPanel>
          {role !== "front_desk" && <ActionPanel title="Change plan with pro-rata credit">{sell("change")}</ActionPanel>}
        </div>
        <ActionPanel title="Other payment"><OperationForm action="invoice.other" fields={[
          { key: "member_id", type: "member", required: true }, { key: "item", label: "What is this for?", required: true, max: 120 },
          { key: "amount_paise", label: "Total (₹)", type: "money", required: true },
          { key: "paid_paise", label: "Amount received (₹)", type: "money" },
          { key: "promised_by", label: "Balance promised by", type: "date" }, ...tenderFields,
        ]} confirm="Record this charge and any payment received."/></ActionPanel>
        {!!pending.length && <ActionPanel title={`Pending member UPI payments (${pending.length})`}>
          {pending.map(item => <div className="card stack" key={str(item.id)}><h3>{str(item.who)}</h3><p>{str(item.number)} · {money(item.amount_paise)}</p>
            <OperationForm action="pending.confirm" initial={{ id: item.id }} fields={[
              { key: "amount_paise", label: "Received (₹)", type: "money", value: Number(item.amount_paise) / 100, required: true },
              { key: "reference", label: "UPI reference", required: true },
            ]} confirm="Confirm the matching credit in the gym’s UPI or bank statement."/>
          </div>)}</ActionPanel>}
        {!!review.length && <ActionPanel title="Online payments needing review"><Table data={review} columns={["number", "payment_ref", "amount_paise", "recorded_at"]}/></ActionPanel>}
        <h2 className="subhead">Invoices</h2>
        <InvoiceCards data={invoices} cfg={cfg} role={role} collect={shortcut === "collect"}/>
        {next(invoices.length, 20)}
        <ActionPanel title="Payment register">
          {!payments.length && <Empty>No payment entries.</Empty>}
          {payments.map(item => <article className="card ops-record stack" key={str(item.id)}><div className="ops-record-top">
            <div><h3>{str(item.who)}</h3><p>{str(item.number)} · {day(item.received_at)}</p></div><div><strong>{money(item.amount_paise)}</strong><Status value={item.status}/></div></div>
            {(item.can_void === true || owner && item.status === "confirmed" && Number(item.amount_paise) > 0) && <details className="ops-inline-details"><summary>Corrections</summary>
              {item.can_void === true && <OperationForm action="payment.void" initial={{ id: item.id }} fields={[reason]} confirm={`Void this ${money(item.amount_paise)} payment.`}
                submit="Void payment" kind="danger"/>}
              {owner && <OperationForm action="payment.refund" initial={{ id: item.id }} fields={[
                { key: "amount_paise", label: "Refund (₹)", type: "money", required: true, value: Number(item.amount_paise) / 100 },
                { key: "reference", label: "Refund reference" }, reason,
              ]} confirm={`Record the refund and void the original invoice ${str(item.number)}.`} submit="Refund payment" kind="danger"/>}
            </details>}
          </article>)}
        </ActionPanel></>);
    }
    case "attendance": {
      const attendance = await list("attendance", { from, to, limit: 100 });
      return page(<><ActionPanel title="Record an arrival or override" open={shortcut === "check"}><CheckInForm/></ActionPanel>
        <DateRange from={from} to={to}/><AttendanceList data={attendance}/></>, "Reception log · IST",
        <Link href="/studio/reception" className="button button--ghost">Open reception</Link>);
    }
    case "cash": {
      const selected = owner ? from ?? today : today;
      const [cash, upi] = await Promise.all([single("cash", { from: selected }), list("upi_reconcile", { from: selected, to: selected, limit: 100 })]);
      return page(<>{owner && <form className="ops-range card"><label>Closing date<input type="date" name="from" defaultValue={selected} max={today}/></label>
        <button className="button button--ghost">Open date</button></form>}<CashClosing key={selected} cash={cash} upi={upi} role={role} date={selected}/></>, day(selected));
    }
    case "leads": {
      const [items, team] = await Promise.all([list("leads", { id, offset, limit: 60 }), list("assignable_staff")]);
      if (id && items[0]) return <div className="stack ops-section"><PageTitle title={str(items[0].name)} detail={label(str(items[0].source))}>
        <Link href="/studio/leads" className="button button--ghost">Enquiry board</Link></PageTitle><LeadProfile item={items[0]} staff={team}/></div>;
      return page(<><ActionPanel title="New enquiry" open={shortcut === "new"}><LeadForm staff={team}/></ActionPanel>
        <LeadBoard data={items}/>{next(items.length, 60)}</>);
    }
    case "followups": return page(<Followups tasks={await list("followups", { limit: 100 })} allowRefresh/>, `${day(today)} · IST`);
    case "staff": return page(<StaffCards people={await list("staff")}/>);
    case "pt": {
      const [data, coaches] = await Promise.all([single("pt", { id, from, to }), list("coaches")]);
      return page(<><DateRange from={from} to={to} heading="Session dates"><input type="hidden" name="id" value={id ?? ""}/></DateRange>
        <PTPanel data={data} coaches={coaches} role={role} member={id}/></>, "Packs, bookings and delivered sessions");
    }
    case "programs": {
      const [data, library] = await Promise.all([single("programs", { id }), single("library")]);
      return page(<ProgramPanel data={data} library={library} member={id}/>);
    }
    case "measurements": return page(<MeasurementPanel items={id ? await list("measurements", { id }) : []} member={id}/>);
    case "expenses": return page(<><DateRange from={from} to={to}/><ExpensePanel items={await list("expenses", { from, to })} open={shortcut === "new"}/></>);
    case "inventory": return page(<StockPanel value={await single("inventory")} role={role}/>);
    case "equipment": return page(<EquipmentPanel data={await single("equipment")} role={role}/>);
    case "reports": {
      const tax = await single("billing_flags");
      const options = ["revenue", "membership", "leads", "attendance", "trainers", ...(tax.gst_enabled === true ? ["gst"] : []), ...(owner ? ["profit"] : [])];
      const kind = options.includes(str(query.kind)) ? str(query.kind) : "revenue";
      const filter = { kind, ...(from ? { from } : {}), ...(to ? { to } : {}) };
      return page(<><nav className="ops-chips" aria-label="Report type">
        {options.map(value => <Link key={value} className="ops-chip" aria-current={kind === value ? "page" : undefined}
          href={`/studio/reports?${new URLSearchParams({ ...filter, kind: value })}`}>{value === "profit" ? "Profit & loss" : label(value)}</Link>)}
        </nav><DateRange from={from} to={to} kind={kind}/>
        <ReportPanel data={await single("report", filter)} kind={kind}/></>, "Date ranges use IST", <a className="button button--ghost"
          href={`/api/operations/export?${new URLSearchParams({ section: "report", ...filter })}`}>Export CSV</a>);
    }
    case "settings": {
      const [cfg, templates, plans] = await Promise.all([single("settings"), list("templates"), list("plans")]);
      return page(<><ActionPanel title="Gym, UPI and membership rules" open><SettingsForm cfg={cfg}/></ActionPanel>
        <section id="plans" className="stack"><h2 className="subhead">Plans & prices</h2>
          {plans.map(plan => <ActionPanel key={str(plan.id)} title={`${str(plan.name)} · ${money(plan.price_paise)}`}>
            <PlanForm plan={plan} gst={cfg.gst_enabled === true}/>
          </ActionPanel>)}
          <ActionPanel title="Create a plan"><PlanForm gst={cfg.gst_enabled === true}/></ActionPanel>
        </section><ReminderTemplates templates={templates}/></>);

    }
    case "audit": {
      const entries = await list("audit", { q: search, limit: 40, offset });
      return page(<><form className="ops-range card"><label>Action contains<input name="q" defaultValue={search}/></label>
        <button className="button button--ghost">Filter</button></form>{!entries.length && <Empty>No matching events.</Empty>}
        {entries.map(item => <ActionPanel key={str(item.id)} title={`${str(item.action)} · ${day(item.created_at)}`}>
          <p>{str(item.reason)}</p><pre className="ops-json">{JSON.stringify(item, null, 2)}</pre>
        </ActionPanel>)}{next(entries.length, 40)}</>, "Read-only record of operational changes");
    }
    case "import": return page(<><p>Working from paper? <Link className="text-link" href="/studio/register">Use Register entry</Link>.</p><RosterImport/></>);
  }
}
