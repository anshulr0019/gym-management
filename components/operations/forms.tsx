"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BottomSheet, Toast } from "@/components/ui/controls";
import { operationsAction, operationsRead } from "./client";
import { day, gymDate, label, money, previousDay, row, rows, str, ui, type Data } from "@/lib/operations/shared";

import type { Choice, Field } from "@/lib/operations/fields";
export type { Choice, Field } from "@/lib/operations/fields";

export function MemberPicker({ name = "member_id", value, required, caption = ui.member }: { name?: string; value?: string; required?: boolean; caption?: string }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(value ?? "");
  const [items, setItems] = useState<Data[]>([]);
  const [state, setState] = useState("");
  useEffect(() => {
    if (query.trim().length < 2 || selected) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      operationsRead("members", { q: query.trim(), limit: 7 }, controller.signal).then(result => {
        setItems(rows(result)); setState(rows(result).length ? "" : "No matching members.");
      }).catch(() => { if (!controller.signal.aborted) setState("Member search unavailable."); });
    }, 230);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query, selected]);
  return <div className="ops-member-picker">
    <label htmlFor={id}>{caption}</label>
    <input id={id} value={query || (selected && value === selected ? "Member selected" : "")} placeholder={ui.search}
      onChange={event => { setQuery(event.target.value); setSelected(""); setItems([]); setState(""); }}
      onInvalid={event => event.currentTarget.setCustomValidity("Choose a member from the search results.")}
      onInput={event => event.currentTarget.setCustomValidity("")}
      autoComplete="off" required={required && !selected && query === ""} />
    <input type="hidden" name={name} value={selected} />
    {!selected && items.length > 0 && <div className="ops-picker-options">{items.map(item => <button key={str(item.id)} type="button"
      onClick={() => { setSelected(str(item.id)); setQuery(str(item.full_name)); setItems([]); }}>
      <strong>{str(item.full_name)}</strong><small>{str(item.member_code)} · {str(item.phone).slice(-4)}</small>
    </button>)}</div>}
    {!selected && state && <small className="muted">{state}</small>}
  </div>;
}

function Input({ field }: { field: Field }) {
  const id = useId();
  const title = field.label ?? label(field.key);
  const type = field.type ?? "text";
  const value = field.value == null ? undefined : str(field.value);
  if (type === "member") return <MemberPicker name={field.key} value={value} required={field.required} caption={field.label} />;
  return <div className={`ops-field ops-field--${type}`}>
    {type === "boolean" ? <label className="row"><input name={field.key} type="checkbox" defaultChecked={field.value === true} /> {title}</label> : <>
      <label htmlFor={id}>{title}</label>
      {field.choices ? <select id={id} name={field.key} defaultValue={value ?? ""} required={field.required}>
        {(!field.required || !value) && <option value="">Select {title.toLowerCase()}</option>}
        {field.choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      : type === "textarea" ? <textarea id={id} name={field.key} defaultValue={value} placeholder={field.placeholder} maxLength={field.max ?? 2000} required={field.required} />
      : <input id={id} name={field.key} type={type === "money" || type === "percent" ? "number" : type === "uuid" ? "text" : type}
        defaultValue={value} placeholder={field.placeholder} required={field.required}
        min={field.min ?? (type === "money" || type === "percent" ? 0 : undefined)} max={field.max}
        pattern={type === "uuid" ? "[0-9a-fA-F-]{36}" : undefined}
        inputMode={type === "money" || type === "percent" ? "decimal" : undefined}
        step={type === "money" || type === "percent" ? "0.01" : type === "number" ? "any" : undefined} />}
    </>}
    {field.help && <small className="muted">{field.help}</small>}
  </div>;
}

export function formValues(form: HTMLFormElement, fields: Field[]) {
  const data = new FormData(form);
  const result: Data = {};
  for (const field of fields) {
    const value = str(data.get(field.key)).trim();
    if (field.required && field.type === "member" && !value) throw new Error("Choose a member from the search results.");
    if (!value && (field.omitEmpty || ["number", "money", "percent"].includes(field.type ?? ""))) continue;
    if (field.type === "boolean") result[field.key] = data.has(field.key);
    else if (field.type === "money" || field.type === "percent") {
      const [main, fraction = ""] = value.split(".");
      result[field.key] = Number(main) * 100 + Number(fraction.padEnd(2, "0"));
    } else if (field.type === "number") result[field.key] = Number(value);
    else if (field.type === "datetime-local") result[field.key] = value ? `${value}:00+05:30` : "";
    else result[field.key] = value;
  }
  return result;
}

export function OperationForm({
  action, fields = [], advanced = [], initial = {}, title, submit, confirm, quote, kind, before, extra, advancedExtra, shape, success,
}: {
  action: string; fields?: Field[]; advanced?: Field[]; initial?: Data; title?: string; submit?: string; confirm?: string; quote?: boolean;
  kind?: "inline" | "danger"; before?: ReactNode; extra?: ReactNode; advancedExtra?: ReactNode; shape?: (data: Data) => Data; success?: (result: Data) => ReactNode;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Data | null>(null);
  const [review, setReview] = useState<{ payload: Data; estimate?: Data } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const request = useRef<{ key: string; data: string } | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const resetNotice = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resetNotice.current), []);

  async function commit(payload: Data) {
    setBusy(true); setError("");
    const data = JSON.stringify(payload);
    if (!request.current || request.current.data !== data) request.current = { data, key: crypto.randomUUID() };
    try {
      const response = await operationsAction(action, payload, request.current.key as ReturnType<typeof crypto.randomUUID>);
      setReview(null); setResult(response); request.current = undefined;
      setNotice(ui.saved);
      clearTimeout(resetNotice.current); resetNotice.current = setTimeout(() => setNotice(""), 5000);
      router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : ui.error); }
    finally { setBusy(false); }
  }
  async function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setResult(null);
    try {
      const values = { ...initial, ...formValues(event.currentTarget, [...fields, ...advanced]) };
      const payload = shape ? shape(values) : values;
      if (quote) {
        setBusy(true);
        const estimate = row(await operationsRead("quote", { ...payload, action: action.split(".")[1] }));
        setReview({ payload: { ...payload, quoted_total_paise: estimate.total_paise, quoted_start_on: estimate.start_on, quoted_end_on: estimate.end_on }, estimate });
      } else if (confirm) setReview({ payload });
      else await commit(payload);
    } catch (error) { setError(error instanceof Error ? error.message : ui.error); }
    finally { setBusy(false); }
  }

  return <div className="ops-form-wrap">
    <form className={fields.length ? "stack ops-form" : "ops-form ops-form--button"} onSubmit={event => void prepare(event)} ref={form}>
      {title && <h3>{title}</h3>}
      {before}
      {!!fields.length && <div className="ops-fields">{fields.map(field => <Input key={field.key} field={field} />)}</div>}
      {extra}
      {!!advanced.length && <details className="ops-inline-details"><summary>Additional details</summary>
        <div className="ops-fields">{advanced.map(field => <Input key={field.key} field={field}/>)}</div>{advancedExtra}
      </details>}
      {error && !review && <p className="notice" role="alert">{error}</p>}
      <button className={`button ${kind === "danger" ? "button--ghost ops-danger" : kind === "inline" ? "button--ghost" : "button--accent"}`}
        disabled={busy}>{busy ? ui.working : submit ?? (quote || confirm ? "Review" : ui.save)}</button>
    </form>
    {result && (success ? success(result) : <p className="muted" role="status">{notice}</p>)}
    <BottomSheet open={!!review} close={() => { if (!busy) { setReview(null); setError(""); } }} title={quote ? "Review membership and payment" : "Confirm changes"}>
      {review && <div className="stack">
        {review.estimate ? <>
          <p><strong>{str(review.estimate.plan)}</strong> for {str(review.estimate.member)}</p>
          <p>{day(review.estimate.start_on)} to {day(previousDay(review.estimate.end_on))}</p>
          <dl className="ops-breakdown">
            <dt>Plan and fees</dt><dd>{money(review.estimate.subtotal_paise)}</dd>
            <dt>Discount</dt><dd>{money(review.estimate.discount_paise)}</dd>
            {Number(review.estimate.credit_paise) > 0 && <><dt>Remaining days credit<br/><small>{money(review.estimate.credit_basis_paise)} × {str(review.estimate.remaining_days)} / {str(review.estimate.term_days)} days</small></dt><dd>{money(review.estimate.credit_paise)}</dd></>}
            <dt>Total</dt><dd>{money(review.estimate.total_paise)}</dd>
            <dt>Received</dt><dd>{money(review.payload.paid_paise ?? (review.payload.settle_full ? review.estimate.total_paise : 0))}</dd>
            <dt>Balance</dt><dd>{money(Number(review.estimate.total_paise) - Number(review.payload.paid_paise ?? (review.payload.settle_full ? review.estimate.total_paise : 0)))}</dd>
          </dl>
        </> : <><p>{confirm}</p>{(review.payload.amount_paise != null || review.payload.paid_paise != null) &&
          <strong>{money(review.payload.amount_paise ?? review.payload.paid_paise)}</strong>}</>}
        {error && <p className="notice" role="alert">{error}</p>}
        <button className="button button--accent" disabled={busy} onClick={() => void commit(review.payload)}>{busy ? ui.working : ui.confirm}</button>
      </div>}
    </BottomSheet>
  </div>;
}

export function ActionPanel({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return <details className="card ops-disclosure" open={open || undefined}><summary>{title}</summary><div className="stack">{children}</div></details>;
}

export function useOperationsToast() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    show(next: string, failure = false) {
      clearTimeout(timer.current); setError(failure); setMessage(next);
      timer.current = setTimeout(() => setMessage(""), 5000);
    }, toast: message ? <Toast message={message} error={error}/> : null,
  };
}

export const reason: Field = { key: "reason", label: "Reason", required: true, type: "textarea" };
export const memberField: Field = { key: "member_id", type: "member", required: true };
export const currentDate: Field = { key: "day", label: "Date", type: "date", value: gymDate(), required: true };
