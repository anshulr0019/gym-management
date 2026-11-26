"use client";

import { useState } from "react";
import { Button } from "@/components/ui/primitives";
import { Toast } from "@/components/ui/controls";

export function PrCard({ lift, weight, handle }: { lift: string; weight: number; handle: string }) {
  const [notice, setNotice] = useState("");
  return <><Button type="button" variant="ghost" onClick={async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setNotice("This browser can’t create the PR card."); return; }
    ctx.fillStyle = "#0a0a0b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#d7ff3a";
    ctx.fillRect(78, 146, 924, 5);
    ctx.font = "bold 52px system-ui";
    ctx.fillText("KD FITNESS GYM", 78, 252);
    ctx.fillStyle = "#e8c468";
    ctx.font = "bold 50px system-ui";
    ctx.fillText("VERIFIED PERSONAL RECORD", 78, 690, 924);
    ctx.fillStyle = "#f4f2ee";
    ctx.font = "bold 88px system-ui";
    ctx.fillText(lift.toUpperCase(), 78, 838, 924);
    ctx.fillStyle = "#d7ff3a";
    ctx.font = "bold 208px system-ui";
    ctx.fillText(`${weight} kg`, 72, 1080, 924);
    ctx.fillStyle = "#f4f2ee";
    ctx.font = "bold 56px system-ui";
    ctx.fillText(`@${handle}`, 78, 1222, 924);
    ctx.fillStyle = "#d7ff3a";
    ctx.fillRect(78, 1680, 924, 5);
    ctx.font = "bold 42px system-ui";
    ctx.fillText("BUILT THE HARD WAY.", 78, 1788);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Image encoding failed.")), "image/png");
      });
      const file = new File([blob], "kd-fitness-pr.png", { type: blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setNotice("Couldn’t share the PR card. Try again.");
    }
  }}>Share PR card</Button><Toast message={notice} error /></>;
}
