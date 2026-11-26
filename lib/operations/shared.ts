export type Role = "owner" | "manager" | "front_desk" | "trainer";
export type Data = Record<string, unknown>;
export const staff = ["owner", "manager", "front_desk"] as const;
const supervisors = ["owner", "manager"] as const;
const coaching = ["owner", "manager", "trainer"] as const;
const all = [...staff, "trainer"] as const;

export const ui = {
  studio: "Studio", today: "Today", members: "Members", quick: "Quick actions", more: "More",
  search: "Name, mobile or member ID", searchAction: "Search", save: "Save", back: "Back",
  empty: "Nothing to show yet.", error: "Could not complete the request. Try again.",
  loading: "Loading…", cancel: "Cancel", confirm: "Confirm", working: "Saving…", saved: "Saved.",
  member: "Member", next: "Next", previous: "Previous", payments: "Payments & invoices",
  title: {
    today: "Today", reception: "Reception", register: "Register entry", members: "Members", plans: "Plans & memberships", payments: "Payments & invoices",
    dues: "Dues", attendance: "Attendance", cash: "Cash closing", leads: "Enquiries",
    followups: "Follow-ups", pt: "Personal training", programs: "Workouts & diet",
    measurements: "Measurements", expenses: "Expenses", inventory: "Inventory", equipment: "Equipment",
    reports: "Reports", staff: "Staff", settings: "Settings", audit: "Audit log", import: "Import roster",
  },
  status: {
    active: "Active", expiring: "Expiring", expired: "Expired", frozen: "Frozen", upcoming: "Upcoming",
    lead: "No plan", archived: "Archived", dues: "Dues pending", confirmed: "Confirmed", pending: "Pending", void: "Void",
    trial_booked: "Trial booked", trial_done: "Trial done", new: "New", contacted: "Contacted", joined: "Joined", lost: "Lost",
  },
} as const;

export const permissions = {
  today: staff, reception: staff, register: staff, members: all, plans: staff, payments: staff, dues: staff, attendance: staff, cash: staff,
  leads: staff, followups: staff, pt: all, programs: coaching, measurements: coaching,
  expenses: ["owner"], inventory: staff, equipment: staff, reports: supervisors,
  staff: ["owner"], settings: ["owner"], audit: ["owner"], import: supervisors,
} satisfies Record<keyof typeof ui.title, readonly Role[]>;
export type Section = keyof typeof permissions;
export const sections = Object.keys(permissions) as Section[];
export function permitted(role: Role, section: Section) {
  return (permissions[section] as readonly Role[]).includes(role);
}

export const tenders = ["cash", "upi", "card", "bank", "cheque"] as const;
export const stages = ["new", "contacted", "trial_booked", "trial_done", "joined", "lost"] as const;
export const denominations = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateFormatter = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const timeFormatter = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const dayFormatter = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata" });

export function money(value: unknown) {
  return currency.format(Number(value ?? 0) / 100);
}
export function day(value?: unknown) {
  return value ? dateFormatter.format(new Date(String(value))) : "—";
}
export function time(value?: unknown) {
  return value ? timeFormatter.format(new Date(String(value))) : "—";
}
export function gymDate(now = new Date()) {
  return dayFormatter.format(now);
}
export function previousDay(exclusive: unknown) {
  if (!exclusive) return undefined;
  const date = new Date(String(exclusive));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
export function label(key: string) {
  if (key in ui.status) return ui.status[key as keyof typeof ui.status];
  const friendly: Record<string, string> = {
    upi: "UPI", gst: "GST", gstin: "GSTIN", pt: "PT", pos: "POS", who: "Member", full_name: "Member",
    opening_paise: "Opening float", cash_paise: "Cash received", expenses_paise: "Cash expenses",
    expected_paise: "Expected", counted_paise: "Counted", due_paise: "Balance due", issued_on: "Issued",
    end_on: "End date", joined_on: "Joined", plan_name: "Plan", dob: "Date of birth", cgst_paise: "CGST",
    sgst_paise: "SGST", igst_paise: "IGST", id: "ID", attended_at: "Attended", created_at: "Created",
  };
  return friendly[key] ?? key.replace(/_paise$/, "").replaceAll("_", " ").replace(/^./, char => char.toUpperCase());
}
export function row(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}
export function rows(value: unknown): Data[] {
  return Array.isArray(value) ? value.map(row) : [];
}
export function str(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}
export function upiLink(upi: string, gym: string, amount: number, number: string) {
  return upi ? `upi://pay?${new URLSearchParams({ pa: upi, pn: gym, am: (amount / 100).toFixed(2), cu: "INR", tn: number, tr: number })}` : "";
}
export function formatColumn(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (key.endsWith("_paise")) return money(value);
  if (key.endsWith("_at")) return `${day(value)} · ${time(value)}`;
  if (key.endsWith("_on") || key.endsWith("_by") && key === "promised_by" || ["day", "month", "week", "dob", "last_visit", "valid_until"].includes(key)) return day(value);
  if (key === "mode" || key === "status" || key === "stage") return label(str(value));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return str(value);
}
