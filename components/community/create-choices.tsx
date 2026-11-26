"use client";

import Link from "next/link";
import { Dumbbell, ImagePlus, NotebookPen, Play, Quote } from "lucide-react";
import { useRouter } from "next/navigation";
import { BottomSheet } from "@/components/ui/controls";

const choices = [
  { title: "Start or resume workout", detail: "Log exercises, sets, and rest timer", href: "/app/workouts?view=active", Icon: Play },
  { title: "Quick Log workout", detail: "Paste or dictate workout notes into sets", href: "/app/workouts?quick=1", Icon: NotebookPen },
  { title: "Log a lift", detail: "Submit video proof of your lift", href: "/app/create?mode=lift", Icon: Dumbbell },
  { title: "Physique or progress post", detail: "Share photos from your training", href: "/app/create?mode=post", Icon: ImagePlus },
  { title: "Story or quote", detail: "Share a moment for the next 24 hours", href: "/app/create?mode=story", Icon: Quote },
];

export function CreateChoices() {
  const router = useRouter();
  return (
    <>
      <h1>Create</h1>
      <BottomSheet open close={() => router.replace("/app")} title="Create">
        {choices.map(({ title, detail, href, Icon }) => (
          <Link href={href} key={href} className="card row create-choice">
            <Icon size={26} aria-hidden="true" />
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </Link>
        ))}
        <Link className="text-link" href="/community-guidelines">
          Community guidelines
        </Link>
      </BottomSheet>
    </>
  );
}
