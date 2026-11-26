import { timeZone, type Site } from "@/config/site";

export function currentGymTime(now: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const read = (name: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === name)?.value ?? "";
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(read("weekday")), time: `${read("hour")}:${read("minute")}` };
}

export function openStatus(hours: Site["hours"], now: Date) {
  const { day, time } = currentGymTime(now);
  const shifts = hours.filter((shift) => shift.days.includes(day)).sort((a, b) => a.opens.localeCompare(b.opens));
  const open = shifts.find((shift) => shift.opens <= time && time < shift.closes);
  if (open) return `Open now · Closes at ${open.closes} IST`;
  const later = shifts.find((shift) => shift.opens > time);
  if (later) return `Closed now · Opens at ${later.opens} IST`;
  for (let offset = 1; offset <= 7; offset++) {
    const target = (day + offset) % 7;
    const next = hours.filter((shift) => shift.days.includes(target)).sort((a, b) => a.opens.localeCompare(b.opens))[0];
    if (next) return `Closed now · Opens ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][target]} at ${next.opens} IST`;
  }
  return "Opening hours are coming soon.";
}

export const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
