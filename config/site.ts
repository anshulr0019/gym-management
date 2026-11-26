type Hours = { days: readonly number[]; opens: string; closes: string };
type Plan = { name: string; price: number | null; caption: string; popular?: boolean };
type Trainer = { name: string; speciality: string; photo: string | null };

export type Site = {
  name: string;
  tagline: string;
  address: string;
  area: string;
  city: string;
  mapsUrl: string;
  mapsEmbedUrl: string;
  geo: { latitude: number; longitude: number } | null;
  phone: string;
  whatsapp: string;
  instagram: string;
  hours: readonly Hours[];
  plans: readonly Plan[];
  trainers: readonly Trainer[];
  zones: readonly { name: string; description: string }[];
  owner: string;
  parking: string;
  reviews: readonly { author: string; quote: string }[];
  openedYear: number | null;
  announcement: string;
};

export const site: Site = {
  name: "KD Fitness Gym",
  tagline: "Built the hard way.",
  address: "",
  area: "",
  city: "",
  mapsUrl: "",
  mapsEmbedUrl: "",
  geo: null,
  phone: "",
  whatsapp: "",
  instagram: "",
  hours: [],
  plans: [
    { name: "Monthly", price: null, caption: "Build a routine, one session at a time." },
    { name: "Quarterly", price: null, caption: "Give your training time to work.", popular: true },
    { name: "Half-yearly", price: null, caption: "Stay consistent through a full training block." },
    { name: "Yearly", price: null, caption: "Make the gym part of your year." },
    { name: "Personal training", price: null, caption: "A plan built around your goals." },
  ],
  trainers: [
    { name: "Strength coach", speciality: "Strength training and barbell technique", photo: null },
    { name: "Fitness coach", speciality: "Conditioning and general fitness", photo: null },
  ],
  zones: [
    { name: "Free weights", description: "The big lifts start here." },
    { name: "Machines", description: "Controlled work. Focused effort." },
    { name: "Cardio", description: "Warm up, build endurance, finish strong." },
    { name: "Functional training", description: "Space to move with intent." },
    { name: "Lockers & parking", description: "Ask reception about available facilities." },
  ],
  owner: "",
  parking: "",
  reviews: [],
  openedYear: null,
  announcement: "",
};

export const timeZone = "Asia/Kolkata";
export const lifts = ["Back Squat", "Bench Press", "Deadlift", "Overhead Press", "Weighted Pull-up", "Big 3 Total"] as const;

export function whatsApp(number: string, message: string) {
  return /^\d{8,15}$/.test(number) ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : null;
}

export function planPrice(price: number | null) {
  return price === null ? "Ask for pricing" : new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0,
  }).format(price);
}
