"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, CircleAlert, Clock, Expand, Search, Volume2, WifiOff } from "lucide-react";
import QRCode from "qrcode";
import type QrScanner from "qr-scanner";
import { mediaUrl } from "@/lib/media/shared";
import { receptionPath, receptionToken } from "@/lib/operations/check-in";
import { money, row, rows, str, time, type Data } from "@/lib/operations/shared";
import { operationsAction, operationsRead, OperationsRequestError } from "./client";

type Pending = { id: ReturnType<typeof crypto.randomUUID>; member: string; arrived: string };

async function withQueue<T>(actor: string, access: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`kd-reception-${actor}`, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("manual", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("manual", "readwrite");
      const request = access(transaction.objectStore("manual"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { database.close(); }
}

function photo(value: unknown) {
  return /^members\/[a-f0-9-]{36}$/.test(str(value)) ? mediaUrl(str(value)) : "";
}

export function ReceptionScreen({ actor, alerts: initialAlerts }: { actor: string; alerts: Data[] }) {
  const [online, setOnline] = useState(true);
  const [live, setLive] = useState(false);
  const [image, setImage] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [qrError, setQrError] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Data[]>([]);
  const [searching, setSearching] = useState(false);
  const [arrived, setArrived] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [queueCount, setQueueCount] = useState(0);
  const [pendingResults, setPendingResults] = useState<Data[]>([]);
  const [alerts, setAlerts] = useState(initialAlerts);
  const [sound, setSound] = useState(false);
  const [camera, setCamera] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const seen = useRef(new Set<string>());
  const recentMatches = useRef(new Map<string, Data>());
  const flushing = useRef(false);
  const starting = useRef(false);
  const cursor = useRef(new Date().toISOString());
  const result = pendingResults[0];

  const receive = useCallback((event: Data) => {
    const id = str(event.id);
    if (!id || seen.current.has(id)) return;
    seen.current.add(id);
    if (seen.current.size > 500) {
      const oldest = seen.current.values().next().value;
      if (oldest) seen.current.delete(oldest);
    }
    const response = row(event.result);
    if (response.state === "blocked") setAlerts(current => [event, ...current.filter(item => item.id !== id)].slice(0, 8));
    if (event.occurred_at && Date.parse(str(event.occurred_at)) < Date.now() - 30_000) return;
    setPendingResults(current => [...current, response].slice(-20));
  }, []);

  const show = useCallback((response: Data) => {
    if (response.state === "duplicate") { setMessage(str(response.message)); return; }
    receive({ id: response.event_id ?? crypto.randomUUID(), occurred_at: new Date().toISOString(), result: response });
  }, [receive]);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setPendingResults(current => current.slice(1)), 4000);
    const context = audio.current;
    if (context?.state === "running" && sound) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.value = result.state === "blocked" ? 210 : result.state === "warning" ? 460 : 740;
      gain.gain.setValueAtTime(.08, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .2);
      tone.connect(gain).connect(context.destination);
      tone.start();
      tone.stop(context.currentTime + .21);
    }
    return () => clearTimeout(timer);
  }, [result, sound]);

  useEffect(() => {
    const status = () => setOnline(navigator.onLine);
    const shortcuts = (event: globalThis.KeyboardEvent) => {
      if (event.key === "/" && !(event.target instanceof HTMLElement && event.target.matches("input, textarea, select"))) {
        event.preventDefault(); search.current?.focus();
      }
      if (event.key === "Escape") setPendingResults(current => current.length ? current.slice(1) : current);
    };
    status();
    void withQueue(actor, store => store.count()).then(setQueueCount).catch(() => {});
    window.addEventListener("online", status);
    window.addEventListener("offline", status);
    window.addEventListener("keydown", shortcuts);
    return () => {
      window.removeEventListener("online", status);
      window.removeEventListener("offline", status);
      window.removeEventListener("keydown", shortcuts);
    };
  }, [actor]);

  useEffect(() => {
    if (!online) { setImage(""); return; }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let rotation = 0;
    let expiry = 0;
    const count = setInterval(() => {
      const now = Date.now();
      setSeconds(Math.max(0, Math.ceil((rotation - now) / 1000)));
      if (now >= expiry) setImage("");
    }, 500);
    async function rotate() {
      try {
        const data = await operationsAction("reception.qr");
        const token = receptionToken(data.token);
        if (!token) throw new Error("Could not issue a reception QR.");
        const url = new URL(receptionPath(token), window.location.origin);
        const png = await QRCode.toDataURL(url.href, { width: 420, margin: 3, errorCorrectionLevel: "M" });
        if (stopped) return;
        const serverDelay = Number(data.rotate_at) - Date.now();
        const delay = serverDelay >= 1000 && serverDelay <= 30_000 ? serverDelay : 29_000;
        rotation = Date.now() + delay;
        expiry = rotation + 14_000;
        setImage(png);
        setSeconds(Math.ceil(delay / 1000));
        setQrError("");
        timer = setTimeout(() => void rotate(), delay);
      } catch (error) {
        if (stopped) return;
        setQrError(error instanceof Error ? error.message : "QR unavailable.");
        timer = setTimeout(() => void rotate(), 4000);
      }
    }
    void rotate();
    return () => { stopped = true; clearInterval(count); clearTimeout(timer); };
  }, [online]);

  useEffect(() => {
    if (!online) { setLive(false); return; }
    let stopped = false;
    let close: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function access() {
      const response = await fetch("/api/operations/realtime", { cache: "no-store" });
      if (!response.ok) throw new Error("Live updates are unavailable.");
      return row(await response.json());
    }
    import("@supabase/supabase-js").then(async ({ createClient }) => {
      const config = await access();
      if (stopped) return;
      let accessToken = str(config.token);
      const client = createClient(str(config.url), str(config.key), { accessToken: async () => accessToken });
      await client.realtime.setAuth(accessToken);
      if (stopped) return;
      const channel = client.channel("studio-reception").on("postgres_changes",
        { event: "INSERT", schema: "public", table: "reception_events" },
        event => receive(row(event.new))).subscribe(state => { if (!stopped) setLive(state === "SUBSCRIBED"); });
      close = () => { void client.removeChannel(channel); };
      async function refresh(expires: number) {
        try {
          const next = await access();
          if (stopped) return;
          accessToken = str(next.token);
          await client.realtime.setAuth(accessToken);
          schedule(Number(next.expiresAt));
        } catch { if (!stopped) { setLive(false); timer = setTimeout(() => void refresh(expires), 30_000); } }
      }
      function schedule(expires: number) {
        if (stopped) return;
        const delay = Number.isFinite(expires) ? Math.max(30_000, expires * 1000 - Date.now() - 60_000) : 20 * 60_000;
        timer = setTimeout(() => void refresh(expires), delay);
      }
      schedule(Number(config.expiresAt));
    }).catch(() => { if (!stopped) setLive(false); });
    return () => { stopped = true; close?.(); clearTimeout(timer); };
  }, [online, receive]);

  useEffect(() => {
    if (!online) return;
    let stopped = false;
    const controller = new AbortController();
    async function catchUp() {
      try {
        const since = new Date(Date.parse(cursor.current) - 5000).toISOString();
        const result = rows(await operationsRead("reception_events", { since }, controller.signal));
        if (stopped) return;
        result.forEach(receive);
        const latest = str(result.at(-1)?.occurred_at);
        if (latest && Date.parse(latest) > Date.parse(cursor.current)) cursor.current = latest;
      } catch { /* Realtime and the next poll can still deliver events. */ }
    }
    void catchUp();
    const timer = setInterval(() => void catchUp(), live ? 30_000 : 4000);
    return () => { stopped = true; controller.abort(); clearInterval(timer); };
  }, [online, live, receive]);

  useEffect(() => {
    if (!online) return;
    async function flush() {
      if (flushing.current) return;
      flushing.current = true;
      try {
        const pending = await withQueue<Pending[]>(actor, store => store.getAll());
        for (const check of pending) {
          try {
            const response = await operationsAction("reception.manual", { id: check.member, arrived_at: check.arrived }, check.id);
            await withQueue(actor, store => store.delete(check.id));
            show(response);
          } catch (error) {
            if (!(error instanceof OperationsRequestError) || error.status >= 500 || error.status === 403) break;
            await withQueue(actor, store => store.delete(check.id));
            setMessage(error.message);
          }
        }
      } catch { /* A blocked or unavailable browser storage leaves the queue unchanged. */ }
      finally {
        void withQueue(actor, store => store.count()).then(setQueueCount).catch(() => {});
        flushing.current = false;
      }
    }
    void flush();
    const timer = setInterval(() => void flush(), 8000);
    return () => clearInterval(timer);
  }, [actor, online, show]);

  useEffect(() => {
    const value = query.trim().toLowerCase();
    if (value.length < 2) { setMatches([]); setSearching(false); return; }
    const controller = new AbortController();
    const fromMemory = () => [...recentMatches.current.values()].filter(item => /^\d{4}$/.test(value)
      ? item.last_four === value : str(item.full_name).toLowerCase().includes(value));
    if (!online) { setMatches(fromMemory()); setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const members = rows(await operationsRead("reception_search", { q: value }, controller.signal));
        if (controller.signal.aborted) return;
        for (const member of members) recentMatches.current.set(str(member.id), member);
        setMatches(members);
      } catch { if (!controller.signal.aborted) setMatches(fromMemory()); }
      finally { if (!controller.signal.aborted) setSearching(false); }
    }, 175);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, online]);

  useEffect(() => {
    if (!camera) return;
    let stopped = false;
    let scanner: QrScanner | undefined;
    let last = { value: "", time: 0 };
    import("qr-scanner").then(async ({ default: Scanner }) => {
      if (stopped || !video.current) return;
      scanner = new Scanner(video.current, ({ data }) => {
        const now = Date.now();
        if (starting.current || (last.value === data && now - last.time < 6000)) return;
        starting.current = true;
        last = { value: data, time: now };
        void operationsAction("reception.card", { token: data }).then(show).catch(error => {
          setMessage(error instanceof Error ? error.message : "Could not read the card.");
        }).finally(() => { starting.current = false; });
      }, { highlightScanRegion: true, maxScansPerSecond: 4 });
      await scanner.start();
    }).catch(() => { if (!stopped) { setMessage("Camera unavailable. Allow access or find the member by name."); setCamera(false); } });
    return () => { stopped = true; scanner?.destroy(); };
  }, [camera, show]);

  async function check(member: Data) {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    setMessage("");
    const entry: Pending = { id: crypto.randomUUID(), member: str(member.id),
      arrived: arrived ? `${arrived}:00+05:30` : new Date().toISOString() };
    try {
      if (online) {
        const response = await operationsAction("reception.manual", { id: entry.member, arrived_at: entry.arrived }, entry.id);
        show(response);
      } else throw new Error("Offline");
    } catch (error) {
      if (error instanceof OperationsRequestError && error.status < 500) setMessage(error.message);
      else {
        try {
          if (await withQueue(actor, store => store.count()) >= 200) throw new Error("Manual queue is full.");
          await withQueue(actor, store => store.put(entry));
          setQueueCount(await withQueue(actor, store => store.count()));
          setMessage("Manual entry queued. Reception will get a result after reconnecting.");
        } catch { setMessage("The manual entry could not be queued. Record the arrival time and retry online."); }
      }
    } finally { starting.current = false; setBusy(false); }
  }

  function toggleSound() {
    if (sound) { setSound(false); return; }
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().then(() => setSound(true)).catch(() => setMessage("Sound is unavailable in this browser."));
    } catch { setMessage("Sound is unavailable in this browser."); }
  }

  return <div className="reception desk-panel">
    <div className="reception-top row between">
      <div><p className="eyebrow">KD Fitness</p><h1>Reception</h1></div>
      <div className="ops-button-row">
        <Link className="button button--ghost" href="/studio">Studio</Link>
        <button className="button button--ghost" type="button" onClick={toggleSound} aria-pressed={sound}><Volume2 size={16}/> {sound ? "Sound on" : "Enable sound"}</button>
        <button className="button button--ghost" type="button" onClick={() => {
          const full = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
          void full?.catch(() => setMessage("Press F11 for full screen."));
        }}><Expand size={16}/> Full screen</button>
      </div>
    </div>
    <div className="reception-content">
      <section className="reception-qr" aria-labelledby="reception-scan-title">
        <div className="row between"><span className="reception-tag"><span data-online={live}/> {live ? "Live" : online ? "Syncing" : "Offline"}</span>
          <small><Clock size={13}/> {seconds ? `${seconds}s to refresh` : "Refreshing code"}</small></div>
        <h2 id="reception-scan-title">Scan to check in</h2>
        <p>Open your phone camera and scan the code.</p>
        <div className="reception-code">
          {image ? <img src={image} alt="Scan this code with your phone to check in" width={420} height={420}/>
            : <p>{online ? qrError || "Loading the next QR…" : "QR paused while offline. Ask the desk to check you in."}</p>}
        </div>
      </section>
      <section className="reception-manual stack">
        <div><h2>Find a member</h2><p className="muted">Name or last 4 digits of their phone.</p></div>
        <div className="reception-search"><Search size={19} aria-hidden/><input ref={search} aria-label="Find a member" placeholder="Name or last 4 digits"
          autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && matches.length === 1) { event.preventDefault(); void check(matches[0]); } }}/><kbd>/</kbd></div>
        <div className="reception-matches" aria-busy={searching}>
          {matches.map(member => <button key={str(member.id)} className="reception-member" type="button" disabled={busy}
            onClick={() => void check(member)}>
            {photo(member.photo_key) ? <img className="reception-avatar" src={photo(member.photo_key)} alt="" width={38} height={38}/>
              : <span className="reception-avatar">{str(member.full_name).slice(0, 1)}</span>}
            <span><strong>{str(member.full_name)}</strong><small>{str(member.member_code)}</small></span>
            <span className="reception-check">Check in</span>
          </button>)}
          {!matches.length && query.trim().length > 1 && !searching && <p className="muted">{online ? "No matching members." : "Search offline is limited to members found while online."}</p>}
        </div>
        <details className="reception-backfill"><summary>Record an earlier arrival</summary>
          <label>Arrival date and time (IST)<input type="datetime-local" value={arrived} onChange={event => setArrived(event.target.value)}/></label>
          <p className="muted">Set the time, then choose the member above.</p>
        </details>
        <button className="button button--ghost" type="button" onClick={() => setCamera(value => !value)} disabled={!online}><Camera size={16}/> {camera ? "Close camera" : "Scan member card"}</button>
        {camera && <video ref={video} muted playsInline className="reception-video" aria-label="Member card scanner"/>}
        {(queueCount > 0 || !online) && <p className="row reception-offline"><WifiOff size={16}/> {queueCount} manual {queueCount === 1 ? "entry" : "entries"} queued</p>}
        {message && <p role="status" className="reception-notice">{message}</p>}
      </section>
    </div>
    <section className="reception-alerts" aria-label="Front-desk alerts">
      <h2><CircleAlert size={19} aria-hidden/> Front-desk alerts</h2>
      {alerts.length ? <ul>{alerts.map(event => {
        const info = row(event.result);
        return <li key={str(event.id)}><strong>{str(info.name)}</strong> <span>{str(info.message)}</span> <small>{time(event.occurred_at)}</small></li>;
      })}</ul> : <p className="muted">No check-ins need attention.</p>}
    </section>
    {result && <div className={`reception-result result-${str(result.state)}`} role="status" aria-live="assertive"
      onClick={() => setPendingResults(current => current.slice(1))}>
      {photo(result.photo) ? <img src={photo(result.photo)} alt="" width={128} height={128}/> : result.state === "ok" ? <Check size={60}/> : <CircleAlert size={60}/>}
      {result.name != null && <strong>{str(result.name)}</strong>}
      <p>{str(result.message)}</p>
      {Number(result.due_paise) > 0 && result.state !== "blocked" && <small>{money(result.due_paise)} due</small>}
    </div>}
  </div>;
}
