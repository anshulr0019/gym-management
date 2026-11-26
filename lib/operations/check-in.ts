export function receptionToken(value: unknown): string | undefined {
  return typeof value === "string" && /^kd2\.\d{10}\.[a-f0-9]{16}\.[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export function receptionPath(token: string) {
  return `/check-in?${new URLSearchParams({ code: token })}`;
}

export function signInForReception(token: string, failed = false) {
  return `/sign-in?${new URLSearchParams({ reception: token, ...(failed ? { failed: "1" } : {}) })}`;
}
