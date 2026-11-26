"use client";

import { MessageCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import { ButtonLink } from "@/components/ui/primitives";
import { whatsApp } from "@/config/site";

export function PublicDock({ number }: { number: string }) {
  const path = usePathname();
  const message = path === "/plans" ? "Hi KD Fitness, I’d like to know about the Quarterly plan." :
    path === "/visit" ? "Hi KD Fitness, I’m planning a visit. Can you confirm the gym hours?" :
      "Hi KD Fitness, I’d like to know more about the gym.";
  const chat = whatsApp(number, message);
  return <div className="public-dock">
    <ButtonLink href="/trial">Book a free trial</ButtonLink>
    {chat && <a className="icon-button whatsapp-float" href={chat} aria-label="WhatsApp KD Fitness"><MessageCircle size={22}/></a>}
  </div>;
}
