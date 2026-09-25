"use client"

import { useEffect, useRef } from "react"

export type Presence = "idle" | "listening" | "thinking" | "speaking"

const W = 240
const H = 48
const MID = H / 2
const STEPS = 60

/**
 * His presence: one line. Flat and breathing when idle, a travelling pulse
 * while he thinks, a wave driven by his real loudness while he speaks, and a
 * quick flicker while he listens. Drawn every frame without React re-renders.
 */
export function VoiceLine({ presence, level }: { presence: Presence; level: () => number }) {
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

    const draw = (t: number) => {
      const p = presenceRef.current
      const target =
        p === "speaking" ? 0.25 + level() * 0.75 : p === "listening" ? 0.35 + Math.random() * 0.25 : 0
      smooth += (target - smooth) * 0.2
      const s = t / 1000

      let d = ""
      for (let i = 0; i <= STEPS; i++) {
        const x = (i / STEPS) * W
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
        d += `${i ? "L" : "M"}${x.toFixed(1)} ${(MID + y).toFixed(1)}`
      }
      line.current?.setAttribute("d", d)
      glow.current?.setAttribute("d", d)
      frame = requestAnimationFrame(draw)
    }

    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [level])

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="overflow-visible">
      <defs>
        <linearGradient id="voice-line" x1="0" x2="1">
          <stop offset="0" style={{ stopColor: "var(--brand)", stopOpacity: 0 }} />
          <stop offset="0.5" style={{ stopColor: "var(--brand)", stopOpacity: 1 }} />
          <stop offset="1" style={{ stopColor: "var(--brand)", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path ref={glow} fill="none" stroke="url(#voice-line)" strokeWidth={7} strokeOpacity={0.22} strokeLinecap="round" />
      <path ref={line} fill="none" stroke="url(#voice-line)" strokeWidth={2} strokeLinecap="round" />
    </svg>
  )
}
