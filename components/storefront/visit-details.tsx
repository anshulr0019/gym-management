"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import type { Site } from "@/config/site";
import { openStatus } from "@/lib/site-settings/hours";

export function OpenStatus({ hours, initial }: { hours: Site["hours"]; initial: string }) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const timer = setInterval(() => setValue(openStatus(hours, new Date())), 30_000);
    return () => clearInterval(timer);
  }, [hours]);
  return <p role="status" className="open-status">{value}</p>;
}

export function LazyMap({ url }: { url: string }) {
  const [visible, setVisible] = useState(false);
  if (!url) return <div className="map-placeholder" role="img" aria-label="Map placeholder"><MapPin size={40}/>GYM LOCATION MAP PLACEHOLDER</div>;
  return visible ? <iframe title="KD Fitness gym on Google Maps" src={url} loading="lazy" referrerPolicy="no-referrer" className="gym-map"/> :
    <Button type="button" variant="ghost" onClick={() => setVisible(true)}>Show map</Button>;
}
