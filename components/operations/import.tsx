"use client";

import { useState } from "react";
import Papa from "papaparse";
import { operationsAction } from "./client";
import { Empty } from "./display";
import { registerDate, registerPaise } from "@/lib/operations/register";
import { label, rows, str, type Data } from "@/lib/operations/shared";

const fields = ["full_name", "phone", "email", "joined_on", "plan", "start_on", "end_on", "paid", "due", "mode", "goal", "notes"] as const;
const heading: Record<string, string> = { full_name: "Full name", phone: "Mobile number", joined_on: "Joined on", start_on: "Plan start", end_on: "Last valid day", paid: "Amount paid (₹)", due: "Amount due (₹)", mode: "Payment mode" };
const required = new Set(["full_name", "phone"]);
const aliases: Record<string, string[]> = { full_name: ["full_name", "name", "member_name"], phone: ["phone", "mobile", "mobile_number", "contact"], paid: ["paid", "amount_paid"], due: ["due", "amount_due"], mode: ["mode", "payment_mode"] };
const template = "full_name,phone,email,joined_on,plan,start_on,end_on,paid,due,mode,goal,notes\n";
type Mapping = Partial<Record<typeof fields[number], string>>;
type Result = { index: number; error: string };

export function RosterImport() {
  const [matrix, setMatrix] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Mapping>({});
  const [problems, setProblems] = useState<Result[]>([]);
  const [validated, setValidated] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const headers = matrix[0] ?? [];
  const candidate = matrix.slice(1).map(line => Object.fromEntries(fields.flatMap(key => mapping[key] !== undefined ? [[key, line[Number(mapping[key])] ?? ""]] : [])));
  async function file(input?: File) {
    if (!input) return;
    setBusy(true); setProgress(""); setMatrix([]); setMessage(""); setValidated(false); setDone(false); setProblems([]);
    try {
      if (input.size > 1_000_000) throw new Error("Choose a file under 1 MB.");
      let data;
      if (input.name.toLowerCase().endsWith(".xlsx")) {
        const { readSheet } = await import("read-excel-file/browser");
        data = (await readSheet(input, 1)).map(line => line.map(cell => cell instanceof Date ? cell.toISOString().slice(0, 10) : cell == null ? "" : String(cell).trim()));
      } else if (input.name.toLowerCase().endsWith(".csv")) {
        const parsed = Papa.parse<string[]>(await input.text(), { skipEmptyLines: "greedy" });
        if (parsed.errors.length) throw new Error("The CSV has invalid delimiters or quoted fields.");
        data = parsed.data.map(line => line.map(cell => cell.trim()));
      } else throw new Error("Choose a CSV or .xlsx file.");
      if (data.length < 2 || data.length > 5001 || data[0].length > 120) throw new Error("Include a header and 1 to 5,000 member rows.");
      const normalized = data[0].map(text => text.toLowerCase().replace(/[^a-z0-9]+/g, "_"));
      const guessed: Mapping = {};
      for (const key of fields) {
        const index = normalized.findIndex(text => (aliases[key] ?? [key]).includes(text));
        if (index >= 0) guessed[key] = String(index);
      }
      setMatrix(data); setMapping(guessed);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not read the file."); }
    finally { setBusy(false); }
  }
  async function process(dryRun: boolean) {
    if (fields.some(key => required.has(key) && mapping[key] === undefined)) {
      setMessage("Map the full name and mobile number columns first."); return;
    }
    setBusy(true); setMessage(""); setProgress(""); setValidated(false);
    const errors: Result[] = [];
    const seen = new Set<string>();
    const input = candidate.flatMap((item, index) => {
      const digits = str(item.phone).replace(/\D/g, "").replace(/^91(?=[6-9]\d{9}$)/, "");
      if (!/^[6-9]\d{9}$/.test(digits) || str(item.full_name).length < 2) {
        errors.push({ index: index + 2, error: "Check the full name and Indian mobile number." }); return [];
      }
      if (seen.has(digits)) { errors.push({ index: index + 2, error: "Duplicate mobile number in file." }); return []; }
      seen.add(digits);
      const dates: Data = {};
      for (const key of ["joined_on", "start_on", "end_on"]) {
        if (!item[key]) continue;
        dates[key] = registerDate(item[key]);
        if (!dates[key]) { errors.push({ index: index + 2, error: "Enter valid dates." }); return []; }
      }
      const paid = registerPaise(str(item.paid));
      const due = registerPaise(str(item.due));
      if (paid === null || due === null) { errors.push({ index: index + 2, error: "Enter amounts in rupees with up to two decimal places." }); return []; }
      return [{ index: index + 2, item: { ...item, ...dates, paid_paise: paid, due_paise: due, mode: str(item.mode).toLowerCase() } }];
    });
    let accepted = 0;
    try {
      for (let offset = 0; offset < input.length; offset += 50) {
        const batch = input.slice(offset, offset + 50);
        const result = await operationsAction("import.members", { dry_run: dryRun, rows: batch.map(entry => entry.item) });
        accepted += Number(result.accepted);
        errors.push(...rows(result.errors).map(detail => ({ index: batch[Number(detail.row) - 1]?.index ?? 0, error: str(detail.error) })));
        setProgress(`${Math.min(offset + 50, input.length)} of ${input.length} rows checked`);
      }
      setProblems(errors.sort((a, b) => a.index - b.index));
      setValidated(dryRun && accepted > 0);
      setDone(!dryRun);
      setMessage(dryRun ? `${accepted} rows are ready. ${errors.length} rows need changes.` : `Imported ${accepted} members. ${errors.length} rows were skipped.`);
    } catch (error) {
      setMessage(`${error instanceof Error ? error.message : "Import paused."}${dryRun ? "" : ` ${accepted} rows were already imported.`}`);
    } finally { setBusy(false); }
  }

  return <div className="stack">
    <div className="card stack">
      <h2>Upload the roster</h2>
      <p className="muted">Use CSV or XLSX. Match plan names to Studio. Enter dates as DD/MM, DD/MM/YY or YYYY-MM-DD. Rows with a plan get an opening-balance receipt.</p>
      <a className="button button--ghost" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="kd-member-import.csv">Download template</a>
      <label>Roster file<input type="file" accept=".csv,.xlsx" disabled={busy} onChange={event => void file(event.target.files?.[0])}/></label>
    </div>
    {!!headers.length && <div className="card stack">
      <h2>Map columns</h2><div className="ops-fields">{fields.map(key => <label key={key}>{heading[key] ?? label(key)}{required.has(key) ? " *" : ""}
        <select value={mapping[key] ?? ""} disabled={busy || done} onChange={event => {
          setMapping({ ...mapping, [key]: event.target.value || undefined }); setValidated(false); setProblems([]);
        }}><option value="">Ignore column</option>{headers.map((name, index) => <option key={index} value={index}>{name || `Column ${index + 1}`}</option>)}</select>
      </label>)}</div>
      <h3>Preview</h3>
      <ul className="ops-import-preview">{candidate.slice(0, 5).map((item, index) => <li key={index}>{str(item.full_name) || "Name missing"} · {str(item.phone) || "Mobile missing"}{item.plan && ` · ${str(item.plan)}`}</li>)}</ul>
      <div className="ops-button-row"><button className="button button--ghost" disabled={busy || done} onClick={() => void process(true)}>Validate rows</button>
        <button className="button button--accent" disabled={!validated || busy || done} onClick={() => void process(false)}>Import valid rows</button></div>
    </div>}
    {progress && busy && <p role="status">{progress}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    {!!problems.length && <div className="card stack"><h2>Rows to review</h2><ul className="ops-import-preview">
      {problems.map(item => <li key={item.index}>Row {item.index} · {item.error}</li>)}</ul></div>}
    {!matrix.length && !message && <Empty>Pick a file to preview member records.</Empty>}
  </div>;
}
