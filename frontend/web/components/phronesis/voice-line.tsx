"use client"

import { useEffect, useRef, type RefObject } from "react"

export type Presence = "idle" | "listening" | "thinking" | "speaking"

const W = 240
const H = 48
const MID = H / 2
const STEPS = 60

/**
 * Presence, in two places at once: the line at the bottom of the screen and
 * the horizon of light rising from it. Flat and breathing when idle, a
 * travelling pulse while he thinks, a wave driven by his real loudness while
 * he speaks, and your own loudness while you do.
 *
 * Every frame sets `--h` (how high the light rises), `--la` (how strong) and
 * `--lmix` (his emerald → your white) on `room`. All of it happens outside
 * React renders.
 */
export function VoiceLine({
  presence,
  level,
  listenLevel,
  quiet,
  room,
}: {
  presence: Presence
  /** His loudness, 0-1. */
  level: () => number
  /** Your loudness, 0-1. */
  listenLevel: () => number
  /** 0-1: how far into your silence he is before he answers. */
  quiet: () => number
  room: RefObject<HTMLElement | null>
}) {
  const glow = useRef<SVGPathElement>(null)
  const line = useRef<SVGPathElement>(null)
  const presenceRef = useRef(presence)
  useEffect(() => {
    presenceRef.current = presence
  })

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let frame = 0
    let smooth = 0
    let h = 0.08
    let la = 0.22
    let mixYou = 0

    const draw = (t: number) => {
      const p = presenceRef.current
      const hush = p === "listening" ? quiet() : 0
      const target =
        p === "speaking" ? 0.25 + level() * 0.75 : p === "listening" ? (0.15 + listenLevel() * 0.85) * (1 - hush) : 0
      smooth += (target - smooth) * 0.2
      const s = t / 1000

      let d = ""
      for (let i = 0; i <= STEPS; i++) {
        const u = i / STEPS
        const envelope = Math.sin(Math.PI * u) ** 2 // still at the ends, alive in the middle
        let y = 0
        if (!reduced) {
          if (p === "speaking" || p === "listening") {
            y = smooth * (MID - 4) * envelope * (Math.sin(u * 18 - s * 9) * 0.7 + Math.sin(u * 7 + s * 5) * 0.3)
          } else if (p === "thinking") {
            const pulse = Math.exp(-(((u - ((s * 0.6) % 1)) * 9) ** 2))
            y = 5 * pulse * Math.sin(u * 40 - s * 12)
          } else {
            y = 1.2 * envelope * Math.sin(u * 6 + s * 1.2)
          }
        }
        d += `${i ? "L" : "M"}${(u * W).toFixed(1)} ${(MID + y).toFixed(1)}`
      }
      line.current?.setAttribute("d", d)
      glow.current?.setAttribute("d", d)

      // The horizon: rises with whoever is speaking, draws down as he gets ready to answer.
      let wantH: number, wantLa: number
      if (p === "listening") {
        wantH = (0.25 + smooth * 0.75) * (1 - hush * 0.7)
        wantLa = (0.45 + smooth * 0.55) * (1 - hush * 0.4)
      } else if (p === "speaking") {
        wantH = 0.15 + smooth * 0.85
        wantLa = 0.35 + smooth * 0.65
      } else if (p === "thinking") {
        wantH = 0.22 + 0.08 * Math.sin(s * 3)
        wantLa = 0.45 + 0.1 * Math.sin(s * 3)
      } else {
        wantH = 0.08 + 0.02 * Math.sin(s * 0.8)
        wantLa = 0.22
      }
      if (reduced) wantH = Math.min(wantH, 0.3)
      h += (wantH - h) * 0.12
      la += (wantLa - la) * 0.12
      mixYou += ((p === "listening" ? 1 : 0) - mixYou) * 0.1
      const el = room.current
      if (el) {
        el.style.setProperty("--h", h.toFixed(3))
        el.style.setProperty("--la", la.toFixed(3))
        el.style.setProperty("--lmix", mixYou.toFixed(3))
      }
      frame = requestAnimationFrame(draw)
    }

    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [level, listenLevel, quiet, room])

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="h-12 w-full max-w-60 overflow-visible md:max-w-[620px]"
    >
      <defs>
        <linearGradient id="voice-line" x1="0" x2="1">
          <stop offset="0" style={{ stopColor: "var(--lc)", stopOpacity: 0 }} />
          <stop offset="0.5" style={{ stopColor: "var(--lc)", stopOpacity: 1 }} />
          <stop offset="1" style={{ stopColor: "var(--lc)", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path ref={glow} fill="none" stroke="url(#voice-line)" strokeWidth={7} strokeOpacity={0.22} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path ref={line} fill="none" stroke="url(#voice-line)" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
