import { gymDate, previousDay } from "./shared";

export function registerDate(input: string, today = gymDate()) {
  const value = input.trim();
  let year: number;
  let month: number;
  let day: number;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    [year, month, day] = value.split("-").map(Number);
  } else {
    const parts = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(value);
    if (!parts) return null;
    day = Number(parts[1]);
    month = Number(parts[2]);
    year = parts[3] ? Number(parts[3]) + (parts[3].length === 2 ? 2000 : 0) : Number(today.slice(0, 4));
  }
  if (year < 1900 || year > 9998) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

export function registerEnd(start: string, duration: number, unit: string) {
  const parsed = registerDate(start);
  if (!parsed || !Number.isInteger(duration) || duration < 1) return "";
  const date = new Date(parsed);
  if (unit === "days") date.setUTCDate(date.getUTCDate() + duration - 1);
  else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + duration);
    const limit = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, limit));
    if (day <= limit) return previousDay(date.toISOString().slice(0, 10)) ?? "";
  }
  return date.toISOString().slice(0, 10);
}

export function registerPaise(input: string) {
  const value = input.trim();
  if (!value) return 0;
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null;
  const [units, decimals = ""] = value.split(".");
  const result = Number(units) * 100 + Number(decimals.padEnd(2, "0"));
  return result <= 1_000_000_000 ? result : null;
}
