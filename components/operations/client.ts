import { row, type Data } from "@/lib/operations/shared";

export class OperationsRequestError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export async function operationsAction(action: string, payload: Data = {}, requestId = crypto.randomUUID()) {
  const response = await fetch("/api/operations", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload, requestId }) });
  const result = row(await response.json());
  if (!response.ok) throw new OperationsRequestError(String(result.error ?? "Unable to save. Try again."), response.status);
  return result;
}
export async function operationsRead(section: string, filters: Data = {}, signal?: AbortSignal) {
  const query = new URLSearchParams({ section, filters: JSON.stringify(filters) });
  const response = await fetch(`/api/operations?${query}`, { signal, cache: "no-store" });
  const result: unknown = await response.json();
  if (!response.ok) throw new OperationsRequestError(String(row(result).error ?? "Could not load this information."), response.status);
  return result;
}
