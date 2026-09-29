"use client"

import { useEffect, useRef, useState } from "react"
import { describeCar, en, type Card } from "@phronesis/shared"
import { preferences, usePreference } from "@/hooks/use-preference"
import type { HologramScene } from "./scene"

type HologramCard = Extract<Card, { type: "hologram" }>

/**
 * His hologram of your car, stepping along with what he says: `step` is the
 * sentence he's on. `live` is true while he's still answering; when it goes
 * false the car comes to rest and every sound fades out. The 3D code loads
 * only when a hologram first appears, so Home stays light.
 */
export function Hologram({
  card,
  step,
  live,
  speaking,
}: {
  card: HologramCard
  step: number
  live: boolean
  speaking: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLDivElement>(null)
  const leader = useRef<SVGLineElement>(null)
  const dot = useRef<SVGCircleElement>(null)
  const gauge = useRef<HTMLDivElement>(null)
  const gaugeNumber = useRef<SVGTextElement>(null)
  const gaugeArc = useRef<SVGPathElement>(null)
  const [scene, setScene] = useState<HologramScene | null>(null)
  const [failed, setFailed] = useState(false)
  const [sfx] = usePreference(preferences.sfx)

  // Build the scene once, and take it apart when the card goes.
  useEffect(() => {
    let made: HologramScene | null = null
    let cancelled = false
    const observer = new ResizeObserver(([entry]) => made?.resize(entry.contentRect.width, entry.contentRect.height))
    import("./scene")
      .then(({ HologramScene }) => {
        if (cancelled || !canvas.current) return
        made = new HologramScene(canvas.current, {
          label: label.current!,
          leader: leader.current!,
          dot: dot.current!,
          gauge: gauge.current!,
          gaugeNumber: gaugeNumber.current!,
          gaugeArc: gaugeArc.current!,
        })
        const r = box.current!.getBoundingClientRect()
        made.resize(r.width, r.height)
        observer.observe(box.current!)
        setScene(made)
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
      observer.disconnect()
      made?.dispose()
    }
  }, [])

  useEffect(() => {
    scene?.setSteps(card.steps)
  }, [scene, card])

  useEffect(() => {
    scene?.goTo(step)
  }, [scene, card, step])

  useEffect(() => {
    scene?.setSoundEffects(sfx === "on")
  }, [scene, sfx])

  useEffect(() => {
    scene?.setSpeaking(speaking)
  }, [scene, speaking])

  // When he's done, the car comes to rest and the sounds stop.
  useEffect(() => {
    if (scene && !live) scene.settle()
  }, [scene, live])

  // Leaving the page (another tab, the phone locked) stops the sounds too.
  useEffect(() => {
    const hide = () => document.hidden && scene?.settle()
    document.addEventListener("visibilitychange", hide)
    return () => document.removeEventListener("visibilitychange", hide)
  }, [scene])

  if (failed) return null
  return (
    <section
      aria-label={en.cards.hologram}
      // Always dark, in either theme: the hologram is light in a dark room.
      className="ph-answer relative h-[34svh] min-h-56 w-full touch-none overflow-hidden bg-[#030807] bg-[radial-gradient(90%_70%_at_50%_85%,rgb(47_211_154/0.12),transparent_70%)] text-white ring-1 ring-foreground/10 md:h-[40svh]"
      ref={box}
    >
      <canvas ref={canvas} className="block size-full" aria-label={en.cards.hologramHint} />
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <line ref={leader} strokeWidth="1" style={{ opacity: 0, transition: "opacity .4s" }} />
        <circle ref={dot} r="3" style={{ opacity: 0, transition: "opacity .4s" }} />
      </svg>
      <div
        ref={label}
        data-on="false"
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-full border border-current bg-black/80 px-2.5 py-1.5 font-heading text-[0.6875rem] font-semibold tracking-widest whitespace-nowrap uppercase opacity-0 transition-opacity duration-400 data-[on=true]:opacity-100 [&_small]:mt-0.5 [&_small]:block [&_small]:font-sans [&_small]:text-xs [&_small]:font-medium [&_small]:tracking-normal [&_small]:text-white [&_small]:normal-case"
      />
      <div ref={gauge} className="pointer-events-none absolute top-3 left-3 w-28 opacity-0 transition-opacity duration-500 [&.on]:opacity-100" aria-hidden="true">
        <svg viewBox="0 0 150 96" className="block h-auto w-full overflow-visible">
          <path d="M12 86 A63 63 0 0 1 138 86" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="6" />
          <path ref={gaugeArc} d="M12 86 A63 63 0 0 1 138 86" fill="none" stroke="#2fd39a" strokeWidth="6" pathLength={100} strokeDasharray="0 100" />
          <text ref={gaugeNumber} x="75" y="74" textAnchor="middle" className="fill-white font-heading text-[34px] font-semibold tabular-nums">
            0
          </text>
          <text x="75" y="92" textAnchor="middle" className="fill-white/60 font-heading text-[10px] font-semibold tracking-widest">
            KM/H
          </text>
        </svg>
      </div>
      {card.car && (
        <span className="pointer-events-none absolute top-3 right-3 border border-white/15 px-2 py-1 font-heading text-[0.625rem] font-semibold tracking-widest text-white/60 uppercase">
          {describeCar(card.car)}
        </span>
      )}
    </section>
  )
}
