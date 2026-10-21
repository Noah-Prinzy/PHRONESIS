"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { en } from "@phronesis/shared"
import { Mark } from "./brand"
import { LETTERS, PHI, WIDTH } from "./intro-geometry"

/*
 * The intro. First launch: a point of light becomes his horizon, draws the ring,
 * swings upright and strikes; the Φ becomes the O of PHRΦNESIS; the name
 * dissolves, the Φ returns to the centre, and its stem melts into a drop that
 * falls onto his voice line. Every launch after: the Φ draws, strikes and drops,
 * in about two seconds. The sound is designed to these exact times.
 */

const STEM = 122
const R = PHI.R
const r = R - STEM * 0.95
const HALF = STEM * 0.95
const STEM_LEN = 2 * R + 300
const PAD = 260
const VBW = WIDTH + PAD * 2
const CX = -PAD + VBW / 2 // the screen's centre, in the wordmark's units
const MID = (R + r) / 2
const CIRC = 2 * Math.PI * MID
const DROP = "M -95 -50 H 95 V 140 H -95 Z" // a square of light
const SEEN_KEY = "ph-intro-seen"

function cutRing(cx: number, cy: number) {
  const dR = Math.sqrt(R * R - HALF * HALF), dr = Math.sqrt(r * r - HALF * HALF), L = cx - HALF, X = cx + HALF
  return `M${L} ${cy - dR}A${R} ${R} 0 0 0 ${L} ${cy + dR}L${L} ${cy + dr}A${r} ${r} 0 0 1 ${L} ${cy - dr}Z` +
    `M${X} ${cy - dR}A${R} ${R} 0 0 1 ${X} ${cy + dR}L${X} ${cy + dr}A${r} ${r} 0 0 0 ${X} ${cy - dr}Z`
}

// Beats, in ms. The first launch's sound (intro.mp3) peaks on the strike and the landing;
// later launches play only its ending (intro-short.mp3), timed to the drop.
const FIRST = { dot: 200, line: 550, ring: 1050, swing: 1750, strike: 2100, move: 2500, letters: 2650, tag: 3300, out: 4500, centre: 5000, melt: 5750, fall: 6250, land: 6850, light: 7050, greet: 7550 }
const LATER = { dot: 0, line: 120, ring: 220, swing: 480, strike: 680, melt: 960, fall: 1350, land: 1900, light: 2000, greet: 2300 }

function readSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1"
  } catch {
    return false
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1")
  } catch {
    // private browsing: the full intro simply plays again next time
  }
}
const noSubscription = () => () => {}

export function Intro({ onDone, leaving, full = false }: { onDone: () => void; leaving: boolean; full?: boolean }) {
  // null on the server; on the client, whether this browser has seen the intro before.
  const seen = useSyncExternalStore(noSubscription, readSeen, () => null)
  // checking: seeing whether the browser will play sound without a tap · gate: it won't, so we ask for one · running
  const [stage, setStage] = useState<"checking" | "gate" | "running">("checking")
  const doneRef = useRef(false)
  const anims = useRef<Animation[]>([])
  const audio = useRef<HTMLAudioElement | null>(null)

  const phiG = useRef<SVGGElement>(null)
  const flash = useRef<SVGCircleElement>(null)
  const ringDraw = useRef<SVGCircleElement>(null)
  const ringCut = useRef<SVGPathElement>(null)
  const bar = useRef<SVGRectElement>(null)
  const barGlow = useRef<SVGRectElement>(null)
  const dot = useRef<SVGCircleElement>(null)
  const drop = useRef<SVGPathElement>(null)
  const letters = useRef<(SVGPathElement | null)[]>([])
  const tagline = useRef<HTMLParagraphElement>(null)
  const vline = useRef<HTMLDivElement>(null)
  const glow = useRef<HTMLDivElement>(null)

  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    markSeen()
    onDone()
  }, [onDone])

  const skip = useCallback(() => {
    audio.current?.pause()
    anims.current.forEach((a) => {
      try {
        a.finish()
      } catch {
        // an animation with no end can't be finished; it's hidden with the rest
      }
    })
    finish()
  }, [finish])

  // full: always the whole intro (the stage plays it for an audience every time).
  const first = full || seen === false
  // One sound for the whole intro, created once (React runs effects twice in development).
  const soundFor = useCallback(() => {
    if (!audio.current) audio.current = new Audio(first ? "/sounds/intro.mp3" : "/sounds/intro-short.mp3")
    return audio.current
  }, [first])

  // Browsers only play sound after you've tapped the page. Try straight away: if the browser
  // allows it, the intro starts with sound; if it refuses, ask for one tap rather than play silent.
  useEffect(() => {
    if (seen === null || doneRef.current) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return finish() // no intro at all
    soundFor().play().then(
      () => setStage("running"),
      () => setStage("gate")
    )
  }, [seen, finish, soundFor])

  // The tap: start the sound inside it (the strictest browsers require that), then the picture.
  const begin = () => {
    soundFor().play().catch(() => {})
    setStage("running")
  }

  const shouldRun = seen !== null && stage === "running"

  useEffect(() => {
    if (!shouldRun || doneRef.current) return
    const t = first ? FIRST : LATER
    const sp = first ? 1 : 0.55
    const w = window.innerWidth, h = window.innerHeight, short = Math.min(w, h)
    const upp = VBW / short // wordmark units per screen pixel
    const small = w < 768
    const centred = (share: number) => {
      const s = (short * share * upp) / (2 * R)
      return { s, t: `translate(${CX - PHI.cx}px, 0px) translate(${PHI.cx}px, ${PHI.cy}px) scale(${s}) translate(${-PHI.cx}px, ${-PHI.cy}px)` }
    }
    const big = centred(small ? 0.46 : 0.34)
    const back = centred(small ? 0.36 : 0.24)

    // Land the drop exactly on Home's voice line, which sits underneath.
    const line = document.querySelector("[data-voice-line] svg")?.getBoundingClientRect()
    const lineY = line ? line.top + line.height / 2 : h - 76
    const lineW = line ? line.width : small ? 240 : 620
    if (vline.current) {
      vline.current.style.top = `${lineY}px`
      vline.current.style.width = `${lineW}px`
    }
    const toY = (px: number) => PHI.cy + (px - h / 2) * upp
    if (tagline.current) tagline.current.style.top = `${h / 2 + (R + 190) * (short / VBW) + (small ? 18 : 30)}px`

    const A = (el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
      if (!el) return
      anims.current.push(el.animate(frames, { fill: "forwards", easing: "cubic-bezier(.2,.8,.2,1)", ...opts }))
    }

    // Line the sound up with the first frame of the picture. It's already allowed to play (either
    // the browser said yes, or you tapped), so this also restarts it if anything paused it.
    const sound = soundFor()
    sound.currentTime = 0
    sound.play().catch(() => {})

    const start = first ? big.t : back.t
    A(phiG.current, [{ transform: start }, { transform: start }], { duration: 1, fill: "both" })
    // A point of light; it stretches into the horizon.
    A(dot.current, [{ opacity: 0, transform: "scale(0)" }, { opacity: 1, transform: "scale(1)" }], { delay: t.dot, duration: 350 * sp })
    A(dot.current, [{ opacity: 1 }, { opacity: 0 }], { delay: t.line, duration: 200 * sp })
    A(bar.current, [{ transform: "rotate(0deg) translateX(0px) scaleX(0.05)", opacity: 1 }, { transform: "rotate(0deg) translateX(0px) scaleX(1)", opacity: 1 }], { delay: t.line, duration: 500 * sp, easing: "cubic-bezier(.6,0,.2,1)" })
    // The ring draws itself; the horizon swings upright; the ring parts around it.
    A(ringDraw.current, [{ strokeDashoffset: CIRC }, { strokeDashoffset: 0 }], { delay: t.ring, duration: 700 * sp, easing: "cubic-bezier(.5,0,.2,1)" })
    A(bar.current, [{ transform: "rotate(0deg) translateX(0px) scaleX(1)" }, { transform: "rotate(90deg) translateX(0px) scaleX(1)" }], { delay: t.swing, duration: 350 * sp, easing: "cubic-bezier(.5,-0.3,.3,1.3)" })
    A(ringDraw.current, [{ opacity: 1 }, { opacity: 0 }], { delay: t.strike, duration: 60 })
    A(ringCut.current, [{ opacity: 0 }, { opacity: 1 }], { delay: t.strike, duration: 60 })
    A(flash.current, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1)", offset: 0.25 }, { opacity: 0, transform: "scale(1.3)" }], { delay: t.strike, duration: 900 * sp, easing: "ease-out" })
    A(barGlow.current, [{ opacity: 0, transform: "rotate(90deg)" }, { opacity: 0.9, transform: "rotate(90deg)", offset: 0.2 }, { opacity: 0, transform: "rotate(90deg)" }], { delay: t.strike, duration: 800 * sp })

    if (first) {
      const f = FIRST
      // The Φ becomes the O, the letters sweep in around it, the tagline appears.
      A(phiG.current, [{ transform: big.t }, { transform: "translate(0px, 0px) scale(1)" }], { delay: f.move, duration: 650, easing: "cubic-bezier(.65,0,.25,1)" })
      ;[2, 3, 1, 4, 0, 5, 6, 7].forEach((li, k) => {
        const dir = LETTERS[li].cx < PHI.cx ? 1 : -1
        A(letters.current[li], [{ opacity: 0, transform: `translateX(${dir * 520}px)`, filter: "blur(260px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { delay: f.letters + k * 55, duration: 480 })
      })
      tagline.current?.querySelectorAll<HTMLElement>(".ph-intro-word").forEach((word, i) =>
        A(word, [{ opacity: 0, filter: "blur(7px)", transform: "translateY(.3em)" }, { opacity: 1, filter: "blur(0)", transform: "none" }], { delay: f.tag + i * 130, duration: 420, easing: "ease-out" })
      )
      // The name dissolves; the Φ glides back to the centre.
      letters.current.forEach((le, k) => A(le, [{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(200px)" }], { delay: f.out + Math.abs(k - 2.5) * 40, duration: 500, easing: "ease-in" }))
      A(tagline.current, [{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(6px)" }], { delay: f.out, duration: 450, easing: "ease-in" })
      A(phiG.current, [{ transform: "translate(0px, 0px) scale(1)" }, { transform: back.t }], { delay: f.centre, duration: 700, easing: "cubic-bezier(.65,0,.25,1)" })
    }

    // The stem melts into a drop while the ring closes and fades; the drop falls onto his voice line.
    A(bar.current, [{ transform: "rotate(90deg) translateX(0px) scaleX(1)" }, { transform: `rotate(90deg) translateX(${STEM_LEN / 2 - STEM}px) scaleX(0.08)` }], { delay: t.melt, duration: 500 * sp, easing: "cubic-bezier(.55,0,.8,.5)" })
    A(bar.current, [{ opacity: 1 }, { opacity: 0 }], { delay: t.melt + 470 * sp, duration: 60 })
    A(ringCut.current, [{ opacity: 1 }, { opacity: 0 }], { delay: t.melt, duration: 250 })
    A(ringDraw.current, [{ opacity: 0 }, { opacity: 1 }], { delay: t.melt, duration: 250 })
    A(ringDraw.current, [{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(120px)" }], { delay: t.melt + 350 * sp, duration: 600 * sp, easing: "ease-in" })
    const startY = PHI.cy + (STEM_LEN / 2 - STEM * 0.6) * back.s
    const ds = back.s * 0.62
    const landY = toY(lineY)
    A(drop.current, [{ opacity: 0, transform: `translate(${CX}px, ${startY}px) scale(${ds * 0.2})` }, { opacity: 1, transform: `translate(${CX}px, ${startY}px) scale(${ds})` }], { delay: t.fall - 180 * sp, duration: 200 * sp })
    A(drop.current, [{ transform: `translate(${CX}px, ${startY}px) scale(${ds})` }, { transform: `translate(${CX}px, ${landY - 140 * ds * 1.25}px) scale(${ds * 0.85}, ${ds * 1.25})` }], { delay: t.fall, duration: t.land - t.fall, easing: "cubic-bezier(.55,0,1,.45)" })
    A(drop.current, [{ opacity: 1, transform: `translate(${CX}px, ${landY - 140 * ds * 1.25}px) scale(${ds * 0.85}, ${ds * 1.25})` }, { opacity: 0, transform: `translate(${CX}px, ${landY}px) scale(${ds * 2.4}, ${ds * 0.15})` }], { delay: t.land, duration: 160, easing: "ease-out" })
    // It spreads into the line, and the room lights up.
    A(vline.current, [{ opacity: 1, transform: "translate(-50%, -50%) scaleX(0)" }, { opacity: 1, transform: "translate(-50%, -50%) scaleX(1)" }], { delay: t.land, duration: 520, easing: "cubic-bezier(.2,.9,.2,1)" })
    A(glow.current, [{ opacity: 0 }, { opacity: 1 }], { delay: t.light, duration: 900, easing: "ease-out" })

    // Hand over to Home as the greeting is due.
    const handOver = window.setTimeout(finish, t.greet)
    return () => {
      window.clearTimeout(handOver)
      // The sound outlives the intro: its tail (the impact's roar and reverb) plays on under
      // Home's greeting. Only a skip, or leaving before the intro ends, stops it early.
      if (!doneRef.current) sound.pause()
    }
  }, [shouldRun, first, finish, soundFor])

  // Escape skips, like a tap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && shouldRun) skip()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [shouldRun, skip])

  if (seen === null) return <div className="fixed inset-0 z-50 bg-background" aria-hidden="true" />

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-background text-foreground transition-opacity duration-500"
      style={{ opacity: leaving ? 0 : 1, pointerEvents: leaving ? "none" : undefined }}
      onClick={shouldRun ? skip : undefined}
    >
      {stage === "checking" ? null : stage === "gate" ? (
        // The browser won't play sound until you tap: one tap starts the intro with its sound.
        <button
          type="button"
          onClick={begin}
          className="flex h-full w-full flex-col items-center justify-center gap-6 outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          autoFocus
        >
          <Mark className="size-16 text-foreground" />
          <span className="text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">{en.intro.begin}</span>
        </button>
      ) : (
        <>
          <div ref={glow} className="ph-intro-glow pointer-events-none absolute inset-0 opacity-0" />
          <svg
            aria-hidden="true"
            className="absolute inset-0 h-full w-full overflow-visible"
            viewBox={`${-PAD} ${PHI.cy - VBW / 2} ${VBW} ${VBW}`}
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <radialGradient id="ph-intro-flash">
                <stop offset="0" style={{ stopColor: "var(--brand)", stopOpacity: 0.55 }} />
                <stop offset="0.45" style={{ stopColor: "var(--brand)", stopOpacity: 0.18 }} />
                <stop offset="1" style={{ stopColor: "var(--brand)", stopOpacity: 0 }} />
              </radialGradient>
              <filter id="ph-intro-soft" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="40" />
              </filter>
            </defs>
            {LETTERS.map((l, i) => (
              <path key={i} ref={(el) => { letters.current[i] = el }} d={l.d} fill="currentColor" opacity={0} />
            ))}
            <g ref={phiG}>
              <circle ref={flash} cx={PHI.cx} cy={PHI.cy} r={R * 1.9} fill="url(#ph-intro-flash)" opacity={0} style={{ transformBox: "fill-box", transformOrigin: "center" }} />
              <circle ref={ringDraw} cx={PHI.cx} cy={PHI.cy} r={MID} fill="none" stroke="currentColor" strokeWidth={R - r} strokeDasharray={CIRC} strokeDashoffset={CIRC} transform={`rotate(90 ${PHI.cx} ${PHI.cy})`} />
              <path ref={ringCut} d={cutRing(PHI.cx, PHI.cy)} fill="currentColor" opacity={0} />
              <rect ref={bar} x={PHI.cx - STEM_LEN / 2} y={PHI.cy - STEM / 2} width={STEM_LEN} height={STEM} fill="var(--brand)" opacity={0} style={{ transformBox: "fill-box", transformOrigin: "center" }} />
              <rect ref={barGlow} x={PHI.cx - STEM_LEN / 2} y={PHI.cy - STEM / 2} width={STEM_LEN} height={STEM} fill="var(--brand)" filter="url(#ph-intro-soft)" opacity={0} style={{ transformBox: "fill-box", transformOrigin: "center" }} />
              <circle ref={dot} cx={PHI.cx} cy={PHI.cy} r={STEM * 0.7} fill="var(--brand)" opacity={0} style={{ transformBox: "fill-box", transformOrigin: "center" }} />
            </g>
            <path ref={drop} d={DROP} fill="var(--brand)" opacity={0} />
          </svg>
          <p ref={tagline} className="absolute right-0 left-0 m-0 text-center text-[1.0625rem] font-medium text-muted-foreground md:text-2xl">
            {en.tagline.split(" ").map((word, i) => (
              <span key={i}>
                {i > 0 && " "}
                <span className="ph-intro-word inline-block opacity-0">{word}</span>
              </span>
            ))}
          </p>
          <div ref={vline} className="ph-intro-line absolute left-1/2 h-0.5 opacity-0" />
          <span className="absolute top-[calc(1rem+env(safe-area-inset-top))] right-4 text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">
            {en.intro.skip}
          </span>
        </>
      )}
    </div>
  )
}
