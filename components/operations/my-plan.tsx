"use client";

import Link from "next/link";
import { useState } from "react";
import { day, gymDate, label, money, row, rows, str, time, type Data } from "@/lib/operations/shared";
import { ActionPanel, OperationForm } from "./forms";
import { AttendanceCalendar, Empty, MemberStrip } from "./display";
import { MeasurementHistory, ProgramEntries } from "./training";
import { ReceiptActions } from "./billing";

export function LinkMembership() {
  const success = (value: Data) => value.linked ? <Link className="button button--accent" href="/app/my-plan">Open my plan</Link>
    : <p className="notice" role="status">No match found. Ask reception for a fresh link code.</p>;
  return <div className="card stack">
    <h2>Connect your gym record</h2><p>Use the email address registered with reception or enter the one-time code they gave you.</p>
    <OperationForm action="self.link_email" kind="inline" submit="Match my verified email" success={success}/>
    <OperationForm action="self.link" fields={[{ key: "code", label: "One-time link code", required: true, max: 16 }]} submit="Link membership" success={success}/>
  </div>;
}

type RazorpayCheckout = new (config: Data) => { open(): void };
let checkoutScript: Promise<void> | undefined;
function loadCheckout() {
  checkoutScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true; script.onload = () => resolve(); script.onerror = () => { script.remove(); checkoutScript = undefined; reject(new Error("Online checkout could not load.")); };
    document.head.append(script);
  });
  return checkoutScript;
}
function PayBalance({ invoice, online }: { invoice: Data; online: boolean }) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [payment, setPayment] = useState("");
  const [busy, setBusy] = useState(false);
  const id = str(invoice.id);
  async function checkout() {
    setError(""); setBusy(true);
    try {
      await loadCheckout();
      const response = await fetch("/api/operations/razorpay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = row(await response.json());
      if (!response.ok) throw new Error(str(data.error) || "Online checkout is unavailable.");
      const Razorpay = (window as unknown as { Razorpay?: RazorpayCheckout }).Razorpay;
      if (!Razorpay) throw new Error("Online checkout did not initialise.");
      new Razorpay({ key: data.key, amount: data.amount, currency: "INR", order_id: data.id, name: "KD Fitness",
        handler: () => setPayment("Payment submitted. Your balance updates after Razorpay confirms it."), theme: { color: "#121314" } }).open();
    } catch (error) { setError(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    {!link && <OperationForm action="self.pay" initial={{ id }} submit="Prepare UPI payment" success={value => {
      const href = str(value.link);
      return href ? <a className="button button--accent" href={href} onClick={() => setLink(href)}>Pay {money(value.amount_paise)} in UPI app</a> : <p className="notice">Ask reception for the gym’s payment details.</p>;
    }}/>}
    {link && <><a className="button button--accent" href={link}>Open UPI again</a><small>Reception will confirm the payment against the bank statement.</small></>}
    {online && <button className="button button--ghost" disabled={busy} onClick={() => void checkout()}>Pay online</button>}
    {payment && <p role="status">{payment}</p>}{error && <p className="notice" role="alert">{error}</p>}
  </div>;
}

export function MyPlan({ plan, health, onlineCheckout }: { plan: Data; health: Data; onlineCheckout: boolean }) {
  if (plan.linked !== true) return <div className="stack"><h1>My plan</h1><LinkMembership/></div>;
  const invoices = rows(plan.invoices);
  const requests = rows(plan.requests);
  const [name] = str(plan.full_name).split(" ");
  return <div className="stack ops-self">
    <div><p className="eyebrow">{str(plan.member_code)}</p><h1>My plan</h1><p>Welcome, {name}.</p></div>
    <MemberStrip data={plan}/>
    <section className="card stack"><h2>Check in at reception</h2><p>Scan the QR on the reception laptop with your phone camera. Stay signed in to check in faster.</p></section>
    <ActionPanel title="Renew or request a freeze">
      <p className="muted">Reception will issue a renewal invoice here for you to pay by UPI.</p>
      <OperationForm action="self.request" initial={{ kind: "renew", reason: "Renew membership" }} submit="Request renewal invoice"/>
      <OperationForm action="self.request" initial={{ kind: "freeze" }} fields={[
        { key: "start_on", label: "First frozen day", type: "date", value: gymDate(), required: true },
        { key: "end_on", label: "Return date", type: "date", required: true },
        { key: "reason", type: "textarea", required: true },
      ]} submit="Request freeze"/>
      {requests.map(item => <p key={str(item.id)}>{label(str(item.kind))} · {label(str(item.state))}</p>)}
    </ActionPanel>
    <ActionPanel title="Invoices and balances" open={invoices.some(item => Number(item.due_paise) > 0)}>
      {!invoices.length && <Empty>No invoices yet.</Empty>}
      {invoices.map(item => <article className="ops-record stack" key={str(item.id)}>
        <div className="ops-record-top"><div><h3>{str(item.item)}</h3><p>{str(item.number)} · {day(item.issued_on)}</p></div>
          <strong>{item.voided_at ? "Void" : money(item.total_paise)}</strong></div>
        <ReceiptActions invoice={item}/>
        {!item.voided_at && Number(item.due_paise) > 0 && <PayBalance invoice={item} online={onlineCheckout}/>}
      </article>)}
    </ActionPanel>
    <ActionPanel title="My attendance"><AttendanceCalendar records={Array.isArray(plan.attendance) ? plan.attendance : []}/></ActionPanel>
    <ActionPanel title="Personal training">
      {rows(plan.packs).length ? rows(plan.packs).map(item => <div className="card stack" key={str(item.id)}><h3>{str(item.trainer)}</h3>
        <p>{str(item.remaining)} sessions left · Valid through {day(item.valid_until)}</p>
        {Number(item.remaining) > 0 && <OperationForm action="self.pt_book" initial={{ id: item.id }} fields={[
          { key: "starts_at", label: "Preferred start (IST)", type: "datetime-local", required: true },
        ]} submit="Request a slot"/>}
      </div>) : <Empty>No active PT packs.</Empty>}
      {rows(plan.sessions).map(item => <div className="ops-list-row" key={str(item.id)}><p>{day(item.starts_at)} · {time(item.starts_at)} · {label(str(item.status))}</p>
        {["booked", "done"].includes(str(item.status)) && !item.confirmed_at && Date.parse(str(item.starts_at)) <= Date.now() &&
          <OperationForm action="self.pt_confirm" initial={{ id: item.id }} kind="inline" submit="Confirm session"/>}</div>)}
    </ActionPanel>
    <ActionPanel title="Workout and diet">
      {rows(health.programs).length ? rows(health.programs).map(item => <div className="stack" key={str(item.id)}>
        <h3>{str(item.name)}</h3><ProgramEntries item={item} complete completed={rows(health.completed)}/>
      </div>) : <Empty>Your trainer will share your plan here.</Empty>}
    </ActionPanel>
    <ActionPanel title="Measurements"><MeasurementHistory items={rows(health.measurements)}/></ActionPanel>
    <ActionPanel title="Profile and emergency contact">
      <OperationForm action="self.profile" fields={[
        { key: "address", value: str(plan.address) }, { key: "email", type: "email", value: str(plan.email) },
        { key: "emergency_name", value: str(plan.emergency_name) }, { key: "emergency_phone", type: "tel", value: str(plan.emergency_phone) },
      ]}/>
      <OperationForm action="self.request" initial={{ kind: "phone" }} fields={[{ key: "phone", label: "New mobile number", type: "tel", required: true }]} submit="Request number change"/>
    </ActionPanel>
  </div>;
}
