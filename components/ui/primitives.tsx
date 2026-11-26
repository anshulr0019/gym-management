import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "ghost" | "danger";

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={`button button--${variant} ${className}`} {...props} />;
}

export function ButtonLink({ href, children, variant = "primary", className = "" }: { href: string; children: ReactNode; variant?: Variant; className?: string }) {
  const classes = `button button--${variant} ${className}`;
  return href.startsWith("/") ? <Link className={classes} href={href}>{children}</Link> : <a className={classes} href={href}>{children}</a>;
}

export function IconButton({ label, ...props }: ComponentProps<"button"> & { label: string }) {
  return <button {...props} type={props.type ?? "button"} className={`icon-button ${props.className ?? ""}`} aria-label={label} />;
}

export function Pill({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "accent" | "gold" | "danger" }) {
  return <span className={`pill pill--${tone}`}>{children}</span>;
}

export function Badge({ type }: { type: "verified" | "unverified" | "pr" | "owner" }) {
  const labels = { verified: "Verified", unverified: "Unverified", pr: "New PR", owner: "Owner" };
  return <Pill tone={type === "verified" ? "gold" : type === "unverified" ? "default" : "accent"}>{labels[type]}</Pill>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function Avatar({ name, src, ring }: { name: string; src?: string | null; ring?: "seen" | "unseen" }) {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <span className={`avatar ${ring ? `avatar--${ring}` : ""}`} aria-hidden="true">
    {src ? <img src={src} alt="" width="48" height="48" loading="lazy" /> : letters}
  </span>;
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="empty-state"><h2>{title}</h2><div>{children}</div></Card>;
}

export function Skeleton({ label = "Loading" }: { label?: string }) {
  return <div className="skeleton" role="status"><span className="sr-only">{label}</span></div>;
}

export function Stepper({ current, total }: { current: number; total: number }) {
  return <div className="stepper" aria-label={`Step ${current} of ${total}`}>
    {Array.from({ length: total }, (_, index) => <span key={index} data-active={index + 1 === current} />)}
  </div>;
}

export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true">KD</span><span>KD <b>FITNESS</b></span></span>;
}
