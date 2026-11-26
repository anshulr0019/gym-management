export type Division = "men" | "women" | "open";

const coefficients = {
  men: { minimum: 40, maximum: 210, terms: [-307.75076, 24.0900756, -.1918759221, .0007391293, -.0000010930] },
  women: { minimum: 40, maximum: 150, terms: [-57.96288, 13.6175032, -.1126655495, .0005158568, -.0000010706] },
};

export function dots(lift: number, bodyweight: number, division: Division) {
  if (division === "open" || !Number.isFinite(lift) || !Number.isFinite(bodyweight) || lift <= 0 || bodyweight <= 0) return null;
  const { minimum, maximum, terms } = coefficients[division];
  const mass = Math.max(minimum, Math.min(maximum, bodyweight));
  return lift * 500 / terms.reduce((sum, coefficient, power) => sum + coefficient * mass ** power, 0);
}

export function epley(weight: number, reps: number) {
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export function gymDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
