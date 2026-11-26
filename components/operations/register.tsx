"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, ClipboardList, Plus } from "lucide-react";
import { operationsAction, operationsRead } from "./client";
import { day, gymDate, label, money, row, rows, str, tenders, type Data, type Role } from "@/lib/operations/shared";
import { registerDate, registerEnd, registerPaise } from "@/lib/operations/register";

const columns = [
  ["full_name", "Name"], ["phone", "Phone"], ["gender", "Gender"], ["plan_id", "Plan"],
  ["start_on", "Start date"], ["last_day", "End date"], ["paid", "Paid ₹"], ["due", "Due ₹"],
  ["mode", "Payment mode"], ["notes", "Notes"],
] as const;
type Cell = typeof columns[number][0];
type Draft = { key: string; values: Partial<Record<Cell, string>>; customEnd?: boolean; receipt?: Data };

const choices = {
  gender: [["", "—"], ["woman", "Woman"], ["man", "Man"], ["nonbinary", "Nonbinary"], ["undisclosed", "Undisclosed"]],
  mode: [["", "—"], ...tenders.map(mode => [mode, label(mode)])],
};
const blank = (key: string): Draft => ({ key, values: {} });
const hasValues = (draft: Draft) => Object.values(draft.values).some(Boolean);

export function RegisterEntry({ plans, initial, offset }: { plans: Data[]; initial: Data[]; offset: number }) {
  const [drafts, setDrafts] = useState<Draft[]>([blank("entry-0")]);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const grid = useRef<HTMLTableElement>(null);
  const activeRequests = useRef(new Set<string>());
  const retries = useRef(new Map<string, { fingerprint: string; id: ReturnType<typeof crypto.randomUUID> }>());
  const phoneChecks = useRef(new Map<string, AbortController>());
  const nextKey = useRef(1);
  const pendingRowFocus = useRef<string | null>(null);

  useEffect(() => () => phoneChecks.current.forEach(controller => controller.abort()), []);
  useLayoutEffect(() => {
    if (!pendingRowFocus.current) return;
    const index = drafts.findIndex(draft => draft.key === pendingRowFocus.current);
    if (index < 0) return;
    pendingRowFocus.current = null;
    grid.current?.querySelector<HTMLInputElement>(`[data-row="${index}"][data-cell="0"]`)?.focus();
  }, [drafts]);

  function edit(index: number, cell: Cell, value: string) {
    const key = drafts[index].key;
    if (cell === "phone") {
      phoneChecks.current.get(key)?.abort();
      setDuplicates(current => ({ ...current, [key]: false }));
    }
    setErrors(current => ({ ...current, [key]: "" }));
    setDrafts(current => current.map((draft, i) => {
      if (i !== index) return draft;
      const values = { ...draft.values, [cell]: value };
      const customEnd = cell === "last_day" ? Boolean(value) : draft.customEnd;
      if ((cell === "plan_id" || cell === "start_on") && !customEnd) {
        const plan = plans.find(item => item.id === values.plan_id);
        values.last_day = plan ? registerEnd(values.start_on ?? "", Number(plan.duration), str(plan.duration_unit)) : "";
      }
      return { ...draft, values, customEnd };
    }));
  }

  async function checkPhone(draft: Draft) {
    const phone = draft.values.phone?.trim();
    if (!phone || !/^(?:\+?91[\s-]*)?[6-9][\d\s-]{9,16}$/.test(phone)) return;
    phoneChecks.current.get(draft.key)?.abort();
    const controller = new AbortController();
    phoneChecks.current.set(draft.key, controller);
    try {
      const result = row(await operationsRead("register_phone", { q: phone }, controller.signal));
      if (!controller.signal.aborted) setDuplicates(current => ({ ...current, [draft.key]: result.duplicate === true }));
    } catch { /* Saving a row also checks the number in the database. */ }
  }

  function focus(rowIndex: number, columnIndex: number) {
    requestAnimationFrame(() => {
      const control = grid.current?.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-row="${rowIndex}"][data-cell="${columnIndex}"]`);
      control?.focus();
      if (control instanceof HTMLInputElement) control.select();
    });
  }

  function addRow() {
    const key = `entry-${nextKey.current++}`;
    pendingRowFocus.current = key;
    setDrafts(current => [...current, blank(key)]);
  }

  async function save(draft: Draft, index: number, nextRow = false) {
    if (!hasValues(draft) || draft.receipt || activeRequests.current.has(draft.key)) return;
    const value = draft.values;
    const start = registerDate(value.start_on ?? "");
    const finish = value.last_day ? registerDate(value.last_day) : null;
    const paid = registerPaise(value.paid ?? "");
    const due = registerPaise(value.due ?? "");
    let error = "";
    if (duplicates[draft.key]) error = "This phone number is already in the member register.";
    else if ((value.full_name?.trim().length ?? 0) < 2 || !value.phone || !value.plan_id) error = "Enter a name, phone number and plan.";
    else if (!start || start > gymDate() || (value.last_day && (!finish || finish < start))) error = "Enter valid start and end dates.";
    else if (paid === null || due === null || paid > 0 && !value.mode) error = "Enter valid amounts and select a mode for any payment.";
    setErrors(current => ({ ...current, [draft.key]: error }));
    if (error) return;

    const payload: Data = { full_name: value.full_name, phone: value.phone, gender: value.gender, plan_id: value.plan_id,
      start_on: start, last_day: finish, paid_paise: paid, due_paise: due, mode: value.mode, notes: value.notes };
    const fingerprint = JSON.stringify(payload);
    let request = retries.current.get(draft.key);
    if (!request || request.fingerprint !== fingerprint) {
      request = { fingerprint, id: crypto.randomUUID() };
      retries.current.set(draft.key, request);
    }
    activeRequests.current.add(draft.key);
    setBusy(current => ({ ...current, [draft.key]: true }));
    try {
      const receipt = await operationsAction("register.save", payload, request.id);
      setSaved(current => [{ ...value, ...receipt, item: plans.find(plan => plan.id === value.plan_id)?.name,
        last_day: receipt.end_on, opening_paid_paise: paid, opening_mode: value.mode }, ...current.filter(item => item.id !== receipt.id)]);
      setDrafts(current => current.map(item => item.key === draft.key ? { ...item, receipt } : item));
      if (nextRow && index === drafts.length - 1) addRow();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save this row.";
      setErrors(current => ({ ...current, [draft.key]: message }));
    } finally {
      activeRequests.current.delete(draft.key);
      setBusy(current => ({ ...current, [draft.key]: false }));
    }
  }

  function advance(event: KeyboardEvent, index: number, column: number) {
    if (event.key !== "Enter" && event.key !== "Tab") return;
    if (event.shiftKey && event.key === "Tab" && column === 0 && index === 0) return;
    const direction = event.shiftKey ? -1 : 1;
    const move = column + direction;
    event.preventDefault();
    if (move >= 0 && move < columns.length) focus(index, move);
    else if (direction < 0) focus(index - 1, columns.length - 1);
    else if (index < drafts.length - 1) focus(index + 1, 0);
    else if (drafts[index].receipt || !hasValues(drafts[index])) addRow();
    else void save(drafts[index], index, true);
  }

  return <div className="stack">
    <div className="register-intro">
      <p>Enter dated memberships and dues from the paper register. Use Enter or Tab to move across the row. Leaving the last cell saves a completed row.</p>
      <Link href="/studio/import" className="text-link">Import a CSV or workbook instead</Link>
    </div>
    <div className="register-grid-wrap">
      <table className="register-grid" ref={grid} aria-label="Paper register entry">
        <colgroup><col className="register-col-index"/>{columns.map(([name]) => <col key={name} className={`register-col-${name}`}/>)}<col className="register-col-save"/></colgroup>
        <thead><tr><th scope="col">#</th>{columns.map(([name, heading]) => <th scope="col" key={name}>{heading}</th>)}<th scope="col"><span className="sr-only">Save row</span></th></tr></thead>
        <tbody>{drafts.map((draft, index) => <RegisterRow key={draft.key} error={draft.receipt ? "" : errors[draft.key] || (duplicates[draft.key] ? "This phone number is already in the member register." : "")}>
          <th scope="row">{index + 1}</th>
          {columns.map(([name, label], column) => {
            const common = {
              "aria-label": `${label}, row ${index + 1}`, "data-row": index, "data-cell": column,
              disabled: busy[draft.key] || Boolean(draft.receipt), value: draft.values[name] ?? "",
              onKeyDown: (event: KeyboardEvent) => advance(event, index, column),
              onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => edit(index, name, event.target.value),
            };
            const options = name === "plan_id" ? [["", "Select…"], ...plans.map(plan => [str(plan.id), str(plan.name)])]
              : name === "gender" || name === "mode" ? choices[name] : null;
            return <td key={name}>{options ? <select {...common}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
              : <input {...common} inputMode={name === "phone" ? "tel" : name === "paid" || name === "due" ? "decimal" : "text"}
                placeholder={name === "start_on" ? "DD/MM" : name === "last_day" ? "Auto" : name === "paid" || name === "due" ? "0" : undefined}
                maxLength={name === "notes" ? 500 : name === "full_name" ? 100 : 25}
                onBlur={name === "phone" ? () => { if (!draft.receipt) void checkPhone(draft); } : undefined}
                aria-invalid={name === "phone" && duplicates[draft.key] ? true : undefined} />}</td>;
          })}
          <td>{draft.receipt ? <a className="register-saved" href={`/api/operations/receipt/${str(draft.receipt.id)}`} title={str(draft.receipt.number)} aria-label={`Open ${str(draft.receipt.number)}`} target="_blank" rel="noopener"><Check size={18}/></a>
            : <button type="button" onClick={() => void save(draft, index, true)} disabled={busy[draft.key] || !hasValues(draft)} aria-label={`Save row ${index + 1}`}>{busy[draft.key] ? "…" : "Save"}</button>}</td>
        </RegisterRow>)}</tbody>
      </table>
    </div>
    <div className="row between"><button type="button" className="button button--ghost" onClick={addRow}><Plus size={17}/> Add row</button>
      <small className="muted">End dates include the last day of access.</small></div>
    <section className="register-history stack" aria-label="Saved register rows">
      <h2 className="subhead">Saved entries</h2>
      {saved.length ? <div className="register-grid-wrap"><table className="ops-table">
        <thead><tr>{["Member", "Phone", "Plan", "Start", "End", "Paid", "Due", "Receipt"].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{saved.map(item => <tr key={str(item.id)}>
          <td><Link className="text-link" href={`/studio/members?id=${str(item.member_id)}`}>{str(item.full_name)}</Link></td>
          <td>{str(item.phone)}</td><td>{str(item.item)}</td><td>{day(item.start_on)}</td><td>{day(item.last_day)}</td>
          <td>{money(item.opening_paid_paise)}</td><td>{money(item.due_paise)}</td>
          <td><a className="text-link" href={`/api/operations/receipt/${str(item.id)}`} target="_blank" rel="noopener">{str(item.number)}</a></td>
        </tr>)}</tbody></table></div> : <p className="muted">Saved rows appear here when you return.</p>}
      {offset > 0 || initial.length === 30 ? <nav className="row" aria-label="Saved register pages">
        {offset > 0 && <Link href={`/studio/register?offset=${Math.max(0, offset - 30)}`} className="button button--ghost">Previous</Link>}
        {initial.length === 30 && <Link href={`/studio/register?offset=${offset + 30}`} className="button button--ghost">Next</Link>}
      </nav> : null}
    </section>
  </div>;
}

function RegisterRow({ children, error }: { children: ReactNode; error: string }) {
  return <><tr>{children}</tr>{error && <tr className="register-error"><td colSpan={columns.length + 2} role="alert">{error}</td></tr>}</>;
}

export function MigrationChecklist({ role }: { role: Role }) {
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (dismissed) return null;
  const steps = [
    ["Set plans & prices", "/studio/settings#plans", "/studio/plans"],
    ["Add staff", "/studio/staff", ""],
    ["Enter active members from the register", "/studio/register", "/studio/register"],
    ["Enter dues", "/studio/register", "/studio/register"],
    ["Start using the system for all new payments", "/studio/payments", "/studio/payments"],
  ];
  return <section className="card migration-checklist" aria-label="Migration checklist">
    <div className="row between"><h2><ClipboardList aria-hidden size={19}/> Migration checklist</h2>
      {role !== "front_desk" && <button type="button" className="text-link" disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try { await operationsAction("register.dismiss"); setDismissed(true); }
        catch (cause) { setError(cause instanceof Error ? cause.message : "Could not dismiss the checklist."); }
        finally { setBusy(false); }
      }}>Dismiss</button>}</div>
    <ol>{steps.map(([title, ownerLink, staffLink]) => {
      const href = role === "owner" ? ownerLink : staffLink;
      return <li key={title}>{href ? <Link href={href}>{title}<ChevronDown size={14} aria-hidden/></Link> : <span>{title}</span>}</li>;
    })}</ol>
    {error && <p role="alert">{error}</p>}
  </section>;
}
