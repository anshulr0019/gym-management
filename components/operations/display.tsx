import Link from "next/link";
import type { ReactNode } from "react";
import { day, formatColumn, gymDate, label, money, previousDay, str, ui, type Data } from "@/lib/operations/shared";

export function Status({ value }: { value: unknown }) {
  return <span className={`ops-status ops-status--${str(value)}`}>{label(str(value))}</span>;
}

export function PageTitle({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <div className="ops-heading"><div><p className="eyebrow">KD Fitness Studio</p><h1>{title}</h1>{detail && <p className="muted">{detail}</p>}</div>
    {children && <div className="ops-heading-actions">{children}</div>}</div>;
}

export function Stat({ label: title, value, hint, href }: { label: string; value: ReactNode; hint?: string; href?: string }) {
  const content = <><span>{title}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</>;
  return href ? <Link href={href} className="card ops-stat">{content}</Link> : <div className="card ops-stat">{content}</div>;
}

export function Empty({ children = ui.empty }: { children?: ReactNode }) {
  return <p className="ops-empty">{children}</p>;
}

export function Table({ data, columns, caption }: { data: Data[]; columns: (string | [string, string])[]; caption?: string }) {
  if (!data.length) return <Empty />;
  return <div className="ops-table-wrap" tabIndex={0} role="region" aria-label={caption ?? "Records"}>
    <table className="ops-table">{caption && <caption>{caption}</caption>}
      <thead><tr>{columns.map(col => {
        const [key, title] = typeof col === "string" ? [col, label(col)] : col;
        return <th key={key} scope="col" className={key.endsWith("_paise") ? "ops-amount" : ""}>{title}</th>;
      })}</tr></thead>
      <tbody>{data.map((item, index) => <tr key={str(item.id) || index}>{columns.map(col => {
        const key = typeof col === "string" ? col : col[0];
        return <td key={key} className={key.endsWith("_paise") ? "ops-amount" : ""}>{formatColumn(key, item[key])}</td>;
      })}</tr>)}</tbody>
    </table></div>;
}

export function DateRange({ heading, from, to, kind, children }: { heading?: string; from?: string; to?: string; kind?: string; children?: ReactNode }) {
  return <form className="ops-range card">
    {kind && <input type="hidden" name="kind" value={kind}/>}
    {heading && <strong>{heading}</strong>}
    <label>From<input type="date" name="from" defaultValue={from ?? gymDate()}/></label>
    <label>To<input type="date" name="to" defaultValue={to ?? gymDate()}/></label>
    <button className="button button--ghost">Apply dates</button>{children}
  </form>;
}

export function DaysRing({ end, start }: { end: unknown; start?: unknown }) {
  const left = end ? Math.max(0, Math.round((Date.parse(str(end)) - Date.parse(gymDate())) / 86400000) - 1) : 0;
  const total = start && end ? Math.max(1, Math.round((Date.parse(str(end)) - Date.parse(str(start))) / 86400000)) : 30;
  return <div className="ops-days" aria-label={`${left} days left`}>
    <svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="42" pathLength="100"/>
      <circle cx="48" cy="48" r="42" pathLength="100" strokeDasharray={`${Math.max(0, Math.min(100, left / total * 100))} 100`}/></svg>
    <div><strong>{left}</strong><span>days left</span></div>
  </div>;
}

export function MemberStrip({ data }: { data: Data }) {
  return <div className="card ops-member-banner">
    <DaysRing end={data.end_on} start={data.start_on}/>
    <div className="stack"><div className="row"><Status value={data.status}/>{Number(data.due_paise) > 0 && <Status value="dues"/>}</div>
      <h2>{str(data.plan_name) || "No membership yet"}</h2>
      {data.end_on != null && <p className="muted">Valid through {day(previousDay(data.end_on))}</p>}
      {data.due_paise != null && <p>Balance due <strong className="ops-amount">{money(data.due_paise)}</strong></p>}
    </div>
  </div>;
}

export function AttendanceCalendar({ records }: { records: unknown[] }) {
  const entries = new Set(records.map(value => typeof value === "string" ? value.slice(0, 10) : gymDate(new Date(str((value as Data).arrived_at)))));
  const today = new Date(gymDate());
  const days = Array.from({ length: 35 }, (_, index) => {
    const current = new Date(today);
    current.setUTCDate(current.getUTCDate() - (34 - index));
    return current.toISOString().slice(0, 10);
  });
  return <div className="ops-calendar" aria-label="Attendance for the past 35 days">{days.map(key => <span key={key}
    title={`${day(key)} · ${entries.has(key) ? "Visited" : "No visit"}`} data-visited={entries.has(key)}>{Number(key.slice(-2))}</span>)}</div>;
}

export function Trend({ data, x, y, name }: { data: Data[]; x: string; y: string; name: string }) {
  const points = data.filter(item => item[y] !== null && item[y] !== undefined && Number.isFinite(Number(item[y])));
  if (!points.length) return <Empty>No values recorded yet.</Empty>;
  const values = points.map(item => Number(item[y]));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const coords = values.map((value, index) => [
    points.length === 1 ? 295 : 20 + index / (points.length - 1) * 550,
    102 - ((value - min) / (max - min || 1)) * 79,
  ]);
  return <figure className="ops-chart">
    <figcaption><strong>{name}</strong><span>{formatColumn(y, values.at(-1))}</span></figcaption>
    <svg viewBox="0 0 590 120" role="img" aria-label={`${name}, ${points.length} recorded points`}>
      <path d="M20 103H570 M20 63H570 M20 23H570" className="ops-chart-grid" />
      <polyline points={coords.map(point => point.join(",")).join(" ")} />
      {coords.map(([cx, cy], index) => <circle key={index} cx={cx} cy={cy} r="3.5"><title>{`${formatColumn(x, points[index][x])} · ${formatColumn(y, points[index][y])}`}</title></circle>)}
    </svg>
    <div className="row between muted"><small>{formatColumn(x, points[0][x])}</small><small>{formatColumn(x, points.at(-1)?.[x])}</small></div>
  </figure>;
}
