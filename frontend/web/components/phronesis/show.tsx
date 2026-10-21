"use client"

import { useRef, useState } from "react"
import {
  RiCameraLine,
  RiCloseLine,
  RiImageLine,
  RiMicLine,
  RiPauseFill,
  RiPlayFill,
  RiSendPlaneLine,
  RiVideoOnLine,
} from "@remixicon/react"
import { en, type Shown } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { clock } from "@/lib/media"
import type { CameraMode } from "./camera"
import { cn } from "@/lib/utils"

const t = en.show

/** Something you've added and not sent yet; he starts looking at it straight away. */
export interface Pending extends Shown {
  id: number
  blob: Blob
  format: string
  /** What he noticed in it, or null if he couldn't look. */
  seen: Promise<string | null>
  abort: AbortController
}

function Option({
  icon: Icon,
  title,
  hint,
  onClick,
}: {
  icon: typeof RiCameraLine
  title: string
  hint: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-15 w-full items-center gap-4 border-b px-1 py-2 text-left outline-none last:border-b-0 hover:bg-muted/50 focus-visible:bg-muted/50"
    >
      <span className="flex size-10 shrink-0 items-center justify-center bg-brand/10 text-brand">
        <Icon className="size-5" />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  )
}

/**
 * Show Phronesis: take a photo, record a sound, record a video (all in the
 * app's own recorder), or choose something you already have.
 */
export function ShowSheet({
  open,
  onOpenChange,
  side,
  onCapture,
  onPicked,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  side: "right" | "bottom"
  onCapture: (mode: CameraMode) => void
  onPicked: (file: Blob) => void
}) {
  const any = useRef<HTMLInputElement>(null)

  const picked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    onOpenChange(false)
    onPicked(file)
  }

  const capture = (mode: CameraMode) => {
    onOpenChange(false)
    onCapture(mode)
  }

  return (
    <>
      <input ref={any} type="file" accept="image/*,video/*,audio/*" hidden onChange={picked} />

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side={side} className={side === "bottom" ? "max-h-[85svh]" : ""}>
          <SheetHeader>
            <SheetTitle>{t.title}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col px-5 pb-8">
              <Option icon={RiCameraLine} title={t.photo} hint={t.photoHint} onClick={() => capture("photo")} />
              <Option icon={RiMicLine} title={t.sound} hint={t.soundHint} onClick={() => capture("sound")} />
              <Option icon={RiVideoOnLine} title={t.video} hint={t.videoHint} onClick={() => capture("video")} />
              <Option icon={RiImageLine} title={t.choose} hint={t.chooseHint} onClick={() => any.current?.click()} />
            </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

/** A sound you can play back: a play button and its length. */
function SoundChip({ shown, className }: { shown: Shown; className?: string }) {
  const [playing, setPlaying] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${playing ? t.pause : t.play}: ${t.kinds.sound} ${clock(shown.seconds)}`}
      className={cn("flex flex-col justify-between bg-brand/10 p-2 text-left text-brand", className)}
    >
      <audio
        ref={audio}
        src={shown.url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <span className="flex h-8 items-center gap-[3px]" aria-hidden="true">
        {[5, 11, 18, 9, 4, 15, 20, 10, 5, 13, 7, 4].map((h, i) => (
          <span key={i} className="w-[3px] bg-current" style={{ height: h }} />
        ))}
      </span>
      <span className="flex items-center gap-1 text-[0.6875rem] font-semibold text-foreground">
        {playing ? <RiPauseFill className="size-3" /> : <RiPlayFill className="size-3" />}
        {t.kinds.sound} · {clock(shown.seconds)}
      </span>
    </button>
  )
}

function Thumb({ shown }: { shown: Shown }) {
  if (shown.kind === "sound") return <SoundChip shown={shown} className="size-22" />
  return (
    <div className="relative size-22 overflow-hidden bg-muted">
      {shown.kind === "photo" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimise
        <img src={shown.url} alt={t.kinds.photo} className="size-full object-cover" />
      ) : (
        <>
          <video src={shown.url} muted playsInline preload="metadata" className="size-full object-cover" />
          <span className="absolute bottom-1 left-1 flex items-center gap-1 bg-background/80 px-1.5 py-0.5 text-[0.6875rem] font-semibold">
            <RiPlayFill className="size-3" />
            {clock(shown.seconds)}
          </span>
        </>
      )}
    </div>
  )
}

/** What you've added, waiting beside the line until you talk or send it. */
export function Tray({
  items,
  onRemove,
  onSend,
  disabled,
}: {
  items: Pending[]
  onRemove: (id: number) => void
  onSend: () => void
  disabled?: boolean
}) {
  return (
    <div className="ph-answer relative z-10 mx-auto flex w-full items-end gap-3 px-4 pb-4 md:max-w-3xl md:px-14">
      <ul className="flex flex-wrap items-end gap-3">
        {items.map((item) => (
          <li key={item.id} className="relative ring-1 ring-border">
            <Thumb shown={item} />
            <button
              type="button"
              onClick={() => onRemove(item.id)}
              aria-label={`${t.remove} ${t.kinds[item.kind].toLowerCase()}`}
              // Small to look at, thumb-sized to tap.
              className="absolute -top-2.5 -right-2.5 flex size-6 items-center justify-center bg-foreground text-background before:absolute before:-inset-2.5 before:content-['']"
            >
              <RiCloseLine className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-1 items-end justify-between gap-3">
        <p className="pb-1 text-xs leading-snug text-muted-foreground">{t.trayHint}</p>
        <Button size="icon-lg" aria-label={t.send} onClick={onSend} disabled={disabled}>
          <RiSendPlaneLine />
        </Button>
      </div>
    </div>
  )
}

/** What you showed him, pinned above his answer. */
export function Pinned({ shown: all }: { shown: Shown[] }) {
  // Photos and recordings from an earlier visit weren't kept, so only what's still here is pinned.
  const shown = all.filter((s) => s.url)
  const visual = shown.find((s) => s.kind !== "sound")
  const sounds = shown.filter((s) => s.kind === "sound")
  return (
    <div className="ph-answer flex flex-col gap-2">
      {visual &&
        (visual.kind === "photo" ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimise
          <img
            src={visual.url}
            alt={t.kinds.photo}
            className="max-h-[32svh] w-full object-cover ring-1 ring-border md:w-auto md:max-w-full"
          />
        ) : (
          <video
            src={visual.url}
            controls
            playsInline
            preload="metadata"
            className="max-h-[32svh] w-full bg-black ring-1 ring-border md:w-auto"
          />
        ))}
      {sounds.length > 0 && (
        <div className="flex gap-2">
          {sounds.map((s, i) => (
            <SoundChip key={i} shown={s} className="h-16 w-36" />
          ))}
        </div>
      )}
    </div>
  )
}
