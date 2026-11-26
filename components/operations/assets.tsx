"use client";

import { useState } from "react";
import { tenderFields } from "@/lib/operations/fields";
import { ActionPanel, currentDate, memberField, OperationForm, reason, type Field } from "./forms";
import { ReceiptActions } from "./billing";
import { ImageUpload, PrivatePhoto } from "./images";
import { Empty, Table, Trend } from "./display";
import { day, label, money, row, rows, str, type Data, type Role } from "@/lib/operations/shared";

const categories = ["rent", "salaries", "electricity", "water", "maintenance", "equipment", "marketing", "stock", "other"];
const productCategories = ["supplements", "shakes", "water", "merch", "other"];
export function ExpensePanel({ items, open }: { items: Data[]; open: boolean }) {
  const entry = (item: Data) => <OperationForm action="expense.save" initial={item.id ? { id: item.id } : {}} fields={[
    { key: "category", choices: categories.map(name => [name, label(name)]), value: str(item.category), required: true },
    { key: "amount_paise", label: "Amount (₹)", type: "money", value: item.id ? Number(item.amount_paise) / 100 : undefined, required: true },
    { ...tenderFields[0], value: str(item.mode) || "cash" },
    { ...currentDate, value: str(item.day) || currentDate.value },
    { key: "note", type: "textarea", value: str(item.note) }, { key: "recurring", label: "Draft this expense every month", type: "boolean", value: item.recurring === true },
  ]} confirm="Record this expense. Cash expenses will change the expected till balance."/>;
  return <>
    <ActionPanel title="Add expense" open={open}>{entry({})}</ActionPanel>
    {!items.length && <Empty>No expenses for these dates.</Empty>}
    {items.map(item => <article key={str(item.id)} className="card ops-record stack">
      <div className="ops-record-top"><div><h3>{label(str(item.category))}</h3><small>{day(item.day)} · {label(str(item.mode))} · {label(str(item.state))}</small></div><strong>{money(item.amount_paise)}</strong></div>
      {!!item.note && <p>{str(item.note)}</p>}
      {item.receipt_key != null && <PrivatePhoto image={str(item.receipt_key)} description="Expense receipt"/>}
      {item.state === "recorded" && <ActionPanel title="Attach receipt"><ImageUpload id={str(item.id)} purpose="ops_expense" label="Expense receipt photo"/></ActionPanel>}
      {item.state === "draft" && <ActionPanel title="Review draft">{entry(item)}</ActionPanel>}
      {item.state !== "void" && <ActionPanel title="Void expense"><OperationForm action="expense.void" initial={{ id: item.id }} fields={[reason]}
        confirm={`Void this ${money(item.amount_paise)} expense.`} kind="danger"/></ActionPanel>}
    </article>)}
  </>;
}

export function StockPanel({ value, role }: { value: Data; role: Role }) {
  const products = rows(value.products);
  const admin = role !== "front_desk";
  const entry = (item: Data) => <OperationForm action="product.save" initial={item.id ? { id: item.id } : {}} fields={[
    { key: "name", label: "Product name", required: true, value: str(item.name) }, { key: "category", choices: productCategories.map(name => [name, label(name)]), value: str(item.category), required: true },
    { key: "price_paise", label: "Price (₹)", type: "money", required: true, value: item.price_paise ? Number(item.price_paise) / 100 : undefined },
    ...(value.gst_enabled ? ([{ key: "tax_code", label: "HSN code", value: str(item.tax_code) },
    { key: "tax_bps", label: "Product GST rate (%)", type: "percent", value: item.tax_bps == null ? undefined : Number(item.tax_bps) / 100, max: 100 }] satisfies Field[]) : []),
    { key: "reorder_at", label: "Low-stock threshold", type: "number", min: 0, value: Number(item.reorder_at ?? 0) },
    { key: "active", label: "Available for sale", type: "boolean", value: item.active !== false },
  ]}/>;
  return <>
    {admin && <ActionPanel title="Add product">{entry({})}</ActionPanel>}
    {!products.length && <Empty>No products in the catalogue.</Empty>}
    {products.map(item => <article key={str(item.id)} className="card ops-record stack">
      <div className="ops-record-top"><div><h3>{str(item.name)}</h3><p>{label(str(item.category))}</p></div><strong>{money(item.price_paise)}</strong></div>
      <p className={Number(item.stock) <= Number(item.reorder_at) ? "ops-caution" : "muted"}>{str(item.stock)} in stock{Number(item.stock) <= Number(item.reorder_at) ? " · Low stock" : ""}</p>
      {item.active === true && Number(item.stock) > 0 && <ActionPanel title="Sell product">
        <OperationForm action="product.sell" initial={{ id: item.id }} fields={[memberField, { key: "quantity", type: "number", value: 1, min: 1, max: Number(item.stock), required: true }, ...tenderFields]}
          shape={data => {
            const subtotal = Number(data.quantity) * Number(item.price_paise);
            const total = subtotal + (value.gst_enabled && !value.inclusive ? Math.round(subtotal * Number(item.tax_bps ?? 0) / 10000) : 0);
            return { ...data, quoted_total_paise: total, amount_paise: total };
          }}
          confirm={`Sell ${str(item.name)} at ${money(item.price_paise)} each.`}
          success={result => <ReceiptActions invoice={{ ...result, id: result.invoice_id }}/>}/>
      </ActionPanel>}
      {admin && <ActionPanel title="Manage product and stock">{entry(item)}
        <OperationForm action="stock.adjust" initial={{ id: item.id }} fields={[
          { key: "quantity", label: "Stock change (+in, −out)", type: "number", required: true }, reason,
        ]} confirm="Record a stock movement."/>
      </ActionPanel>}
    </article>)}
    <h2 className="subhead">Stock movements</h2><Table data={rows(value.moves)} columns={["at", "name", "delta", "reason"]}/>
  </>;
}

export function EquipmentPanel({ data, role }: { data: Data; role: Role }) {
  const assets = rows(data.equipment);
  const entry = (item: Data) => <OperationForm action="equipment.save" initial={item.id ? { id: item.id } : {}} fields={[
    { key: "name", required: true, value: str(item.name) }, { key: "location", value: str(item.location) },
    { key: "purchased_on", type: "date", value: str(item.purchased_on) }, { key: "next_service_on", type: "date", value: str(item.next_service_on) },
  ]}/>;
  return <>
    {role !== "front_desk" && <ActionPanel title="Add equipment">{entry({})}</ActionPanel>}
    {!assets.length && <Empty>No equipment listed yet.</Empty>}
    {assets.map(item => <article key={str(item.id)} className="card ops-record stack">
      <div className="ops-record-top"><div><h3>{str(item.name)}</h3><p>{str(item.location)}</p></div><small>Service {day(item.next_service_on)}</small></div>
      <ActionPanel title="Report an issue"><OperationForm action="equipment.issue" initial={{ id: item.id }}
        fields={[{ ...reason, label: "What needs attention?" }]}/></ActionPanel>
      {role !== "front_desk" && <ActionPanel title="Record service or edit equipment">
        <OperationForm action="equipment.service" initial={{ id: item.id }} fields={[
          currentDate, { key: "next_service_on", type: "date" }, { ...reason, label: "Work performed" },
        ]} submit="Record service"/>{entry(item)}
      </ActionPanel>}
    </article>)}
    <h2 className="subhead">Issues and service history</h2><Table data={rows(data.events)} columns={["day", "name", "kind", "note"]}/>
  </>;
}

function Heatmap({ items }: { items: Data[] }) {
  const peak = Math.max(1, ...items.map(item => Number(item.visits)));
  const cells = new Map(items.map(item => [`${str(item.weekday)}:${str(item.hour)}`, Number(item.visits)]));
  return <div className="ops-heatmap" role="region" tabIndex={0} aria-label="Visits by weekday and hour, Indian Standard Time"><table>
    <thead><tr><th>Day</th>{Array.from({ length: 24 }, (_, hour) => <th key={hour}>{hour}</th>)}</tr></thead>
    <tbody>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, index) => <tr key={name}><th scope="row">{name}</th>
      {Array.from({ length: 24 }, (_, hour) => {
        const visits = cells.get(`${index + 1}:${hour}`) ?? 0;
        return <td key={hour} title={`${name} ${String(hour).padStart(2, "0")}:00 · ${visits} visits`}
          style={{ background: visits ? `color-mix(in srgb, var(--accent) ${Math.max(15, visits / peak * 75)}%, var(--panel))` : undefined }}>
          {visits || "·"}</td>;
      })}</tr>)}</tbody></table></div>;
}
const reportColumns: Record<string, Record<string, string[]>> = {
  revenue: { months: ["month", "collected_paise", "invoiced_paise", "dues_paise"], opening: ["month", "register_openings", "historically_paid_paise", "due_paise"], breakdown: ["mode", "staff", "item", "payments", "collected_paise"] },
  membership: { months: ["month", "active_members", "new_memberships", "register_openings", "renewals", "freezes"] },
  leads: { conversion: ["source", "staff", "enquiries", "joined", "lost"], lost_reasons: ["lost_reason", "total"] },
  attendance: { daily: ["day", "visits", "members"], weekly: ["week", "visits", "visits_per_attendee"], inactive: ["member_code", "full_name", "last_visit"] },
  trainers: { trainers: ["trainer", "collected_paise", "sessions_delivered", "commission_paise"] },
  gst: { gst: ["month", "sac", "rate_bps", "taxable_paise", "cgst_paise", "sgst_paise", "igst_paise"] },
  profit: { months: ["month", "collected_paise", "spent_paise", "net_paise"], categories: ["month", "category", "spent_paise"] },
};
export function ReportPanel({ data, kind }: { data: Data; kind: string }) {
  const [inactiveDays, setInactiveDays] = useState(7);
  const months = rows(data.months);
  const renewal = row(data.renewal);
  return <>
    {months.length > 0 && <Trend data={months} x="month" y={kind === "revenue" ? "collected_paise" : kind === "profit" ? "net_paise" : "active_members"}
      name={kind === "revenue" ? "Collections by month" : kind === "profit" ? "Cash-basis profit and loss" : "Active members by month"}/>}
    {kind === "membership" && <dl className="card ops-breakdown">
      <dt>Renewed within 15 days</dt><dd>{Number(renewal.expiries) ? `${Math.round(Number(renewal.renewed) / Number(renewal.expiries) * 100)}%` : "—"}</dd>
      <dt>Churned</dt><dd>{str(renewal.churned)}</dd><dt>Average membership lifetime</dt><dd>{str(data.average_lifetime_days) || "—"} days</dd>
    </dl>}
    {kind === "attendance" && <><h2 className="subhead">Peak hours</h2><Heatmap items={rows(data.heatmap)}/></>}
    {Object.entries(reportColumns[kind] ?? {}).map(([group, cols]) => {
      const entries = rows(data[group]);
      const maxDay = rows(data.daily).at(-1)?.day;
      const filtered = group === "inactive" && maxDay ? entries.filter(item => (Date.parse(str(maxDay)) - Date.parse(str(item.last_visit))) / 86400000 >= inactiveDays) : entries;
      return <section className="stack" key={group}><h2 className="subhead">{label(group)}</h2>
        {group === "inactive" && <label>Days since last visit<select value={inactiveDays} onChange={event => setInactiveDays(Number(event.target.value))}>
          {[7, 14, 30].map(days => <option key={days} value={days}>{days} days</option>)}</select></label>}
        <Table data={filtered} columns={cols}/></section>;
    })}
  </>;
}
