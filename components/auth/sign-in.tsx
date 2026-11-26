"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";
import { post } from "@/lib/client";

interface Turnstile {
  render(element: HTMLElement, options: { sitekey: string; callback: (value: string) => void; "expired-callback": () => void }): string;
  remove(id: string): void;
  reset(id: string): void;
}
declare global { interface Window { turnstile?: Turnstile } }

export function SignInForm({ ready, bounced, siteKey, reception }: { ready: boolean; bounced: boolean; siteKey?: string; reception?: string }) {
  const { register, handleSubmit } = useForm<{ email: string }>();
  const [email, setEmail] = useState("");
  const [lastSentTo, setLastSentTo] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [until, setUntil] = useState(0);
  const [wait, setWait] = useState(0);
  const [message, setMessage] = useState(bounced ? "Google sign-in didn’t finish. Try again." : "");
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const captchaBox = useRef<HTMLDivElement>(null);
  const captchaWidget = useRef<string | undefined>(undefined);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (!siteKey) return;
    const script = document.createElement("script");
    const mount = () => {
      if (captchaBox.current) captchaWidget.current = window.turnstile?.render(captchaBox.current, {
        sitekey: siteKey, callback: setCaptcha, "expired-callback": () => setCaptcha(""),
      });
    };
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.addEventListener("load", mount);
    document.head.append(script);
    return () => {
      script.removeEventListener("load", mount);
      if (captchaWidget.current) window.turnstile?.remove(captchaWidget.current);
      script.remove();
    };
  }, [siteKey]);

  useEffect(() => {
    if (!until) return;
    const update = () => setWait(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [until]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }

  async function send(address: string) {
    address = address.trim().toLowerCase();
    if (address === lastSentTo && Date.now() < until) {
      setEmail(address);
      setMessage("");
      return;
    }
    await perform(async () => {
      try { await post("/api/auth", { action: "send", email: address, captcha: captcha || undefined }); }
      finally {
        if (captchaWidget.current) {
          setCaptcha("");
          window.turnstile?.reset(captchaWidget.current);
        }
      }
      setDigits(Array(6).fill(""));
      setEmail(address);
      setLastSentTo(address);
      setUntil(Date.now() + 60_000);
      requestAnimationFrame(() => boxes.current[0]?.focus());
    });
  }

  function fill(index: number, value: string) {
    const clean = value.replace(/\D/g, "").slice(0, 6);
    setDigits((current) => {
      if (clean.length === 6) return clean.split("");
      const next = [...current];
      if (!clean) next[index] = "";
      else Array.from(clean).forEach((digit, offset) => { if (index + offset < 6) next[index + offset] = digit; });
      return next;
    });
    if (clean) boxes.current[Math.min(5, index + clean.length)]?.focus();
  }

  function verify(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      const response = await post<{ url: string }>("/api/auth", { action: "verify", email, code: digits.join(""), reception });
      window.location.assign(response.url);
    });
  }

  if (!ready) return <p className="toast">Member sign-in will open once the gym connects its sign-in service.</p>;
  return <div className="form-stack">
    {!email && <><Button variant="ghost" disabled={busy} onClick={() => void perform(async () => {
      const result = await post<{ url: string }>("/api/auth", { action: "google", reception });
      window.location.assign(result.url);
    })}>Continue with Google</Button><div className="auth-divider"><span>or use email</span></div></>}
    <div ref={captchaBox} hidden={Boolean(email) && wait > 0} />
    {email ? <form className="form-stack" onSubmit={verify}>
      <p>Enter the six-digit code sent to <strong>{email}</strong>.</p>
      <div className="otp-boxes" role="group" aria-label="Six-digit sign-in code">{digits.map((digit, index) => <input className="input" key={index} ref={(el) => { boxes.current[index] = el; }}
        type="text" inputMode="numeric" autoComplete={index === 0 ? "one-time-code" : "off"} maxLength={index === 0 ? 6 : 1}
        aria-label={`Digit ${index + 1}`} value={digit} onChange={(event) => fill(index, event.target.value)}
        onPaste={(event) => { event.preventDefault(); fill(index, event.clipboardData.getData("text")); }}
        onKeyDown={(event) => { if (event.key === "Backspace" && !digit && index) boxes.current[index - 1]?.focus(); }}/>)}</div>
      <Button disabled={busy || digits.some((digit) => !digit)}>Verify code</Button>
      <div className="row between"><button type="button" className="text-link" disabled={busy} onClick={() => { setEmail(""); setDigits(Array(6).fill("")); setMessage(""); }}>Change email</button>
        <button type="button" className="text-link" disabled={busy || wait > 0 || Boolean(siteKey && !captcha)} onClick={() => void send(email)}>{wait ? `Resend in ${wait}s` : "Resend code"}</button></div>
    </form> : <form className="form-stack" onSubmit={handleSubmit(({ email: address }) => send(address))}>
      <label className="field">Email<input required type="email" autoComplete="email" placeholder="you@example.com" {...register("email")} /></label>
      <Button disabled={busy || Boolean(siteKey && !captcha)}>Send code</Button>
    </form>}
    <Toast message={message} error />
  </div>;
}
