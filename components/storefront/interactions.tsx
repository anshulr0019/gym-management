"use client";

import { useEffect, useId, useState } from "react";

export function SectionReveals() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("revealed");
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -12% 0px" });
    document.querySelectorAll("[data-reveal]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  return null;
}

export function Zones({ zones }: { zones: readonly { name: string; description: string }[] }) {
  const [progress, setProgress] = useState(0);
  return <div>
    <div className="rail" tabIndex={0} role="region" aria-label="Gym zones" onScroll={(event) => {
      const { scrollWidth, clientWidth, scrollLeft } = event.currentTarget;
      setProgress(scrollWidth > clientWidth ? scrollLeft / (scrollWidth - clientWidth) : 0);
    }}>
      {zones.map((zone, index) => <article key={zone.name} className="zone-card">
        <div className={`zone-photo zone-photo--${index % 3}`} role="img" aria-label={`Photo placeholder for ${zone.name}`}><span>ZONE PHOTO PLACEHOLDER</span></div>
        <h3>{zone.name}</h3><p>{zone.description}</p>
      </article>)}
    </div>
    <div className="rail-progress" aria-hidden="true"><span style={{ transform: `translateX(${progress * 300}%)` }} /></div>
  </div>;
}

export function Transformation({ before, after, alt = "Training progress" }: { before?: string; after?: string; alt?: string }) {
  const [position, setPosition] = useState(50);
  const sliderId = useId();
  return <div className="transformation">
    <div className="transformation-panes" style={{ "--split": `${position}%` } as React.CSSProperties}>
      <div className="transform-after">{after ? <img src={after} alt={`${alt} after`} loading="lazy" /> : <span>AFTER PHOTO PLACEHOLDER</span>}</div>
      <div className="transform-before">{before ? <img src={before} alt={`${alt} before`} loading="lazy" /> : <span>BEFORE PHOTO PLACEHOLDER</span>}</div>
      <div className="transform-marker" aria-hidden="true"><i>‹ ›</i></div>
    </div>
    <label className="sr-only" htmlFor={sliderId}>Compare before and after</label>
    <input id={sliderId} type="range" min={0} max={100} value={position} onChange={(event) => setPosition(Number(event.target.value))}/>
  </div>;
}

export function Ticker({ entries }: { entries: string[] }) {
  const [paused, setPaused] = useState(false);
  return <div className="ticker">
    <strong>PR BOARD</strong>
    <button type="button" aria-pressed={paused} aria-label={paused ? "Play PR ticker" : "Pause PR ticker"} onClick={() => setPaused(!paused)}>
      <div className="ticker-track" data-paused={paused}>
        <span>{entries.join("　•　")}</span><span aria-hidden="true">{entries.join("　•　")}</span>
      </div>
    </button>
  </div>;
}
