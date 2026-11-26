import { label, tenders } from "./shared";

export type Choice = [value: string, text: string];
export type Field = {
  key: string; label?: string; type?: "text" | "tel" | "email" | "uuid" | "date" | "datetime-local" | "time" | "number" | "money" | "percent" | "textarea" | "boolean" | "member";
  choices?: Choice[]; value?: string | number | boolean | null; required?: boolean; min?: number; max?: number;
  placeholder?: string; omitEmpty?: boolean; help?: string;
};

const modes: Choice[] = tenders.map(mode => [mode, label(mode)]);
export const tenderFields: Field[] = [
  { key: "mode", choices: modes, value: "cash", required: true },
  { key: "reference", label: "UPI or bank reference", max: 120 },
];
