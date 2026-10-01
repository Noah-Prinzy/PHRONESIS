"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckLine, RiPlayFill } from "@remixicon/react"
import { DEFAULT_VOICE, describeVoice, en, findVoice, VOICES } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { preferences, usePreference } from "@/hooks/use-preference"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { cn } from "@/lib/utils"

const t = en.onboarding

/** Choosing a voice: this device uses it at once, and the account keeps it for every device. */
export function useChooseVoice() {
  const [speaker, setSpeaker] = usePreference(preferences.speaker)
  const choose = useCallback(
    (id: string) => {
      setSpeaker(id)
      void authClient.updateUser({ voice: id } as never).catch(() => {})
    },
    [setSpeaker]
  )
  return [speaker, choose] as const
}

/**
 * Hearing a voice before choosing it: each one's short introduction, made ahead of
 * time (public/voices), so trying voices is instant and costs nothing. A voice without
 * one says it live. `level()` is how loud the preview is, for his voice line.
 */
export function useVoicePreview() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const samples = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const live = useRef<string | null>(null)

  const element = useCallback(() => {
    if (audio.current) return audio.current
    const el = new Audio()
    audio.current = el
    try {
      const ctx = new AudioContext()
      const node = ctx.createAnalyser()
      node.fftSize = 256
      ctx.createMediaElementSource(el).connect(node)
      node.connect(ctx.destination)
      analyser.current = node
      samples.current = new Uint8Array(node.fftSize)
    } catch {
      // No meter: the preview still plays.
    }
    el.onended = () => setPlaying(null)
    return el
  }, [])

  /** Play a voice's introduction; resolves with how long it lasts (ms), once it starts. */
  const play = useCallback(
    (id: string) =>
      new Promise<number>((resolve) => {
        const el = element()
        void (analyser.current?.context as AudioContext | undefined)?.resume()
        if (live.current) URL.revokeObjectURL(live.current)
        live.current = null
        setPlaying(id)
        el.onplaying = () => resolve(Number.isFinite(el.duration) ? el.duration * 1000 : 4000)
        el.onerror = async () => {
          // No introduction made for this voice yet: he says it live.
          el.onerror = null
          const clip = await api.speak(t.voiceIntro, undefined, id).catch(() => null)
          if (!clip) return resolve(0)
          live.current = URL.createObjectURL(clip)
          el.src = live.current
          void el.play().catch(() => resolve(0))
        }
        el.src = `/voices/${id}.mp3`
        void el.play().catch(() => {})
      }),
    [element]
  )

  const stop = useCallback(() => {
    audio.current?.pause()
    setPlaying(null)
  }, [])

  useEffect(() => () => audio.current?.pause(), [])

  const level = useCallback(() => {
    const node = analyser.current
    const data = samples.current
    if (!node || !data || !audio.current || audio.current.paused) return 0
    node.getByteTimeDomainData(data)
    let peak = 0
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128))
    return Math.min(1, peak / 64)
  }, [])

  return { play, stop, level, playing }
}

/**
 * Onboarding: the voices as names on the dark, the one he's speaking in large in the
 * middle and its neighbours faded at the sides. Swipe, drag, the arrows or the arrow
 * keys move between them; landing on one, he says his introduction in it.
 */
export function VoiceCarousel({
  onHear,
  onChoose,
}: {
  /** You've landed on this voice: he says his introduction in it. */
  onHear: (id: string) => void
  onChoose: (id: string) => void
}) {
  const [current, setCurrent] = useState(0)
  const rail = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  const down = useRef<number | null>(null)

  useEffect(() => {
    const el = rail.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const go = (i: number) => {
    const next = Math.max(0, Math.min(VOICES.length - 1, i))
    setCurrent(next)
    onHear(VOICES[next].id)
  }
  const voice = VOICES[current]

  return (
    <div className="ph-answer flex flex-col items-center gap-3 select-none">
      <div
        ref={rail}
        role="listbox"
        aria-label={en.account.hisVoice}
        aria-activedescendant={`voice-${voice.id}`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(current + 1)
          if (e.key === "ArrowLeft") go(current - 1)
        }}
        onPointerDown={(e) => (down.current = e.clientX)}
        onPointerUp={(e) => {
          if (down.current === null) return
          const dx = e.clientX - down.current
          down.current = null
          if (Math.abs(dx) > 40) go(current + (dx < 0 ? 1 : -1))
        }}
        className="relative h-16 w-full cursor-grab touch-pan-y overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:cursor-grabbing md:h-20"
      >
        {VOICES.map((v, i) => {
          const d = i - current
          const x = d === 0 ? 0 : Math.sign(d) * (width * 0.36 + (Math.abs(d) - 1) * width * 0.22)
          return (
            <div
              key={v.id}
              id={`voice-${v.id}`}
              role="option"
              aria-selected={d === 0}
              onClick={() => go(i)}
              style={{ transform: `translate(calc(-50% + ${x}px), -50%) scale(${d === 0 ? 1 : 0.42})`, opacity: d === 0 ? 1 : Math.abs(d) === 1 ? 0.4 : 0 }}
              className={cn(
                "absolute top-1/2 left-1/2 font-heading text-4xl leading-none font-semibold whitespace-nowrap transition-[transform,opacity,color] duration-500 ease-[cubic-bezier(.22,.8,.26,1)] motion-reduce:transition-none md:text-5xl",
                d === 0 ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {v.name}
            </div>
          )
        })}
      </div>
      <div className="flex min-h-11 flex-col items-center gap-1 text-center">
        <span className="min-h-4 text-[0.625rem] font-semibold tracking-widest text-brand uppercase">
          {voice.recommended ? t.recommended : ""}
        </span>
        <span className="text-sm text-muted-foreground md:text-base">{describeVoice(voice)}</span>
      </div>
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon-lg" aria-label={t.previousVoice} disabled={current === 0} onClick={() => go(current - 1)}>
          <RiArrowLeftSLine />
        </Button>
        <span className="min-w-12 text-center text-xs tracking-widest text-muted-foreground tabular-nums">
          {current + 1} / {VOICES.length}
        </span>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={t.nextVoice}
          disabled={current === VOICES.length - 1}
          onClick={() => go(current + 1)}
        >
          <RiArrowRightSLine />
        </Button>
      </div>
      <div className="flex flex-col items-center gap-1 pt-2">
        <Button size="lg" onClick={() => onChoose(voice.id)}>
          {t.useVoice}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChoose(DEFAULT_VOICE)}>
          {t.keepVoice}
        </Button>
      </div>
    </div>
  )
}

/** Account: the voices on hairlines; tap one to hear it and make it his voice. */
export function VoiceList() {
  const [speaker, choose] = useChooseVoice()
  const preview = useVoicePreview()
  return (
    <div role="radiogroup" aria-label={en.account.hisVoice} className="flex flex-col">
      {VOICES.map((v) => {
        const on = v.id === findVoice(speaker).id
        return (
          <div
            key={v.id}
            role="radio"
            aria-checked={on}
            tabIndex={0}
            onClick={() => {
              choose(v.id)
              void preview.play(v.id)
            }}
            onKeyDown={(e) => {
              if (e.key !== " " && e.key !== "Enter") return
              e.preventDefault()
              choose(v.id)
              void preview.play(v.id)
            }}
            className="grid min-h-13 cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)_1.5rem] items-center gap-3 border-b px-4 py-2 outline-none last:border-b-0 hover:bg-muted/40 focus-visible:bg-muted/40"
          >
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={en.account.hear(v.name)}
              className="text-brand"
              onClick={(e) => {
                e.stopPropagation()
                void preview.play(v.id)
              }}
            >
              <RiPlayFill />
            </Button>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className={cn("font-semibold", preview.playing === v.id && "text-brand")}>
                {v.name}
                {v.id === DEFAULT_VOICE && (
                  <span className="ml-2 text-[0.625rem] font-semibold tracking-widest text-brand uppercase">{en.account.defaultVoice}</span>
                )}
              </span>
              <span className="text-xs text-muted-foreground">{describeVoice(v)}</span>
            </span>
            <RiCheckLine className={cn("size-5 text-brand", !on && "invisible")} aria-hidden="true" />
          </div>
        )
      })}
    </div>
  )
}
