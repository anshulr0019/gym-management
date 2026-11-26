"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "./primitives";

export function BottomSheet({ open, close, title, children }: { open: boolean; close: () => void; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = useId();
  const touchY = useRef<number | null>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  return <dialog className="sheet" ref={dialog} aria-labelledby={label}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="sheet-body">
      <div className="sheet-grip" aria-hidden="true" onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        touchY.current = event.clientY;
      }} onPointerUp={(event) => {
        if (touchY.current !== null && event.clientY - touchY.current > 55) close();
        touchY.current = null;
      }} />
      <div className="row between"><h2 id={label}>{title}</h2><IconButton label="Close" onClick={close}><X size={22} /></IconButton></div>
      {children}
    </div>
  </dialog>;
}

export function ConfirmDialog({ title, children, label, confirm }: { title: string; children: ReactNode; label: string; confirm: () => void }) {
  const [open, setOpen] = useState(false);
  return <><Button type="button" variant="danger" onClick={() => setOpen(true)}>{label}</Button>
    <BottomSheet title={title} open={open} close={() => setOpen(false)}>
      <p>{children}</p>
      <Button type="button" variant="danger" onClick={() => { setOpen(false); confirm(); }}>{label}</Button>
    </BottomSheet></>;
}

export function SegmentedControl<T extends string>({ options, value, change, label }: { options: readonly T[]; value: T; change: (value: T) => void; label: string }) {
  return <div className="segments" role="group" aria-label={label}>
    {options.map((option) => <button key={option} type="button" aria-pressed={option === value} onClick={() => change(option)}>{option}</button>)}
  </div>;
}

export function Tabs({ options, value, change, label }: { options: readonly string[]; value: string; change: (value: string) => void; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>
    {options.map((option) => <button type="button" key={option} aria-pressed={value === option} onClick={() => change(option)}>{option}</button>)}
  </div>;
}

export function Toast({ message, error = false }: { message: string; error?: boolean }) {
  return <div className={message ? `toast ${error ? "toast--error" : ""}` : "sr-only"} role={error ? "alert" : "status"}>{message}</div>;
}

export function Counter({ value, suffix = "" }: { value: number | null; suffix?: string }) {
  const target = useRef<HTMLSpanElement>(null);
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    if (value === null || !target.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const update = (now: number) => {
        const progress = Math.min(1, (now - start) / 540);
        setCurrent(Math.round(value * (1 - (1 - progress) ** 3)));
        if (progress < 1) frame = requestAnimationFrame(update);
      };
      frame = requestAnimationFrame(update);
    });
    observer.observe(target.current);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);
  return <span ref={target}><span aria-hidden="true">{current === null ? "—" : current.toLocaleString("en-IN")}{current === null ? "" : suffix}</span>
    <span className="sr-only" aria-live="polite">{value === null ? "Not yet available" : `${value.toLocaleString("en-IN")}${suffix}`}</span></span>;
}
