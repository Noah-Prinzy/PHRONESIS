"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { en, firstName, takeSentences, type Turn } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { useSpeechRecognition, type Heard } from "@/hooks/use-speech-recognition"
import { useVoice } from "@/hooks/use-voice"
import { useWakeWord } from "@/hooks/use-wake-word"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { cn } from "@/lib/utils"
import { Wordmark } from "../brand"
import { Captions, type Spoken } from "../captions"
import { Intro } from "../intro"
import { VoiceLine, type Presence } from "../voice-line"
import { Cues } from "./cues"
import type { StageHolo } from "./holo"

const t = en.stage

/** How long hearing a recording properly may take before the live words are used instead. */
const HEARING_TIMEOUT_MS = 6000
/** After he finishes, his last words stay up for a moment, then step back. */
const REST_AFTER_MS = 2600

// Presentation clickers send these: forward to talk (or send, or cut in), back to stop him.
const FORWARD = new Set(["PageDown", "ArrowRight", "ArrowDown", " ", "Enter"])
const BACK = new Set(["PageUp", "ArrowLeft", "ArrowUp", "Escape"])
// The clicker's "blank screen" button.
const BLANK = new Set(["b", "B", "."])

let nextId = 0

async function hearProperly(text: string, heard: Heard, signal: AbortSignal): Promise<string> {
  const recording = await heard.recording
  if (!recording) return text
  try {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(HEARING_TIMEOUT_MS)])
    const words = await api.transcribe(recording.blob, recording.format, heard.draft, timeout)
    return words ? `${heard.carryOver} ${words}`.trim() : text
  } catch (err) {
    if (signal.aborted) throw err
    return text
  }
}

/**
 * The stage (/demo): Phronesis co-presenting in front of an audience. One full-screen
 * room: the app's intro, then his voice line along the bottom with his words above it,
 * and holograms of whatever part of himself he's explaining building in as he names it. Say "Phronesis…" to talk to him, or use a presentation
 * clicker: forward to talk (again to send now, or to cut in while he speaks), back
 * to stop him, the blank-screen button to dim the stage.
 *
 * Not linked from anywhere. It needs you signed in (it talks through the backend like
 * the app), and nothing said here is saved to your conversations.
 */
export function Stage() {
  const session = authClient.useSession()
  const user = session.data?.user
  const name = user && !user.name.startsWith("+") ? firstName(user.name) : undefined

  const [begun, setBegun] = useState(false)
  // The app's full intro plays once the stage starts; he greets the room as it hands over.
  const [intro, setIntro] = useState<"off" | "on" | "leaving">("off")
  const room = useRef<HTMLElement>(null)
  const [engine, setEngine] = useState<"unknown" | "warming" | "ok" | "down">("unknown")
  const [history, setHistory] = useState<Turn[]>([])
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [rest, setRest] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [dimmed, setDimmed] = useState(false)
  // "/" opens a box to type a question: for rehearsing, or if the room's microphone fails.
  const [typing, setTyping] = useState(false)
  const historyRef = useRef(history)
  const inFlight = useRef<AbortController | null>(null)
  const withdrawn = useRef(new WeakSet<AbortController>())
  useEffect(() => {
    historyRef.current = history
  })

  // The holograms, and which parts of him each sentence names.
  const holo = useRef<StageHolo | null>(null)
  const cues = useRef(new Cues())

  const voice = useVoice(
    useCallback((text: string, ms: number) => {
      setRest(false)
      setSpoken((s) => [...s, { id: nextId++, text, ms }].slice(-4))
      const cued = cues.current.read(text)
      if (cued.fresh && cued.shows.length) holo.current?.clear(true)
      for (const { show, from } of cued.shows) void holo.current?.show(show, from)
    }, [])
  )

  const send = useCallback(
    async (text: string, heard?: Heard) => {
      inFlight.current?.abort()
      voice.stop()
      const controller = new AbortController()
      inFlight.current = controller
      const before = historyRef.current
      setSpoken([])
      setRest(false)
      setStreaming(true)
      // A new question clears the stage; his answer builds its own.
      holo.current?.clear()
      cues.current.reset()
      let full = ""
      let unspoken = ""
      const memos: string[] = []
      try {
        const said = heard ? await hearProperly(text, heard, controller.signal) : text
        if (!said) return
        const turns: Turn[] = [...before, { role: "user", content: said, said }]
        setHistory(turns)
        for await (const event of api.chat(turns, name, controller.signal, "stage")) {
          if (event.kind === "memo") memos.push(event.memo)
          if (event.kind !== "words") continue
          full += event.text
          unspoken += event.text
          const { sentences, rest: remainder } = takeSentences(unspoken)
          unspoken = remainder
          sentences.forEach(voice.say)
        }
        if (unspoken.trim()) voice.say(unspoken.trim())
        setHistory([...turns, { role: "assistant", content: [full, ...memos].join("\n\n").trim(), said: full }])
      } catch {
        if (withdrawn.current.has(controller)) {
          setHistory(before)
        } else if (!controller.signal.aborted && !full) {
          // Nothing came back: on stage he covers for it rather than going quiet.
          setHistory(before)
          voice.say(t.stalled)
        }
      } finally {
        if (inFlight.current === controller) {
          inFlight.current = null
          setStreaming(false)
        }
      }
    },
    [voice, name]
  )

  // You carried on talking before he answered: take the request back and keep listening.
  const resume = useCallback((): string | null => {
    const controller = inFlight.current
    if (!controller) return null
    withdrawn.current.add(controller)
    controller.abort()
    voice.stop()
    setSpoken([])
    return historyRef.current.at(-1)?.role === "user" ? (historyRef.current.at(-1)?.said ?? "") : ""
  }, [voice])

  const hearing = useSpeechRecognition({ onFinal: send, onResume: resume, patience: "normal" })
  const { endGrace } = hearing
  useEffect(() => {
    if (spoken.length > 0) endGrace()
  }, [spoken.length, endGrace])

  const presence: Presence = hearing.listening
    ? "listening"
    : voice.speaking
      ? "speaking"
      : streaming
        ? "thinking"
        : "idle"

  useEffect(() => {
    if (presence !== "idle" || spoken.length === 0) return
    const id = setTimeout(() => setRest(true), REST_AFTER_MS)
    return () => clearTimeout(id)
  }, [presence, spoken.length])

  // His name wakes him while he's idle.
  const { start: listen, sendNow } = hearing
  useWakeWord(
    begun && presence === "idle" && !dimmed && hearing.supported,
    useCallback(
      (rest: string) => {
        setSpoken([])
        listen(rest)
      },
      [listen]
    )
  )

  // The clicker (or the keyboard).
  const forward = useCallback(() => {
    if (!begun) return
    if (hearing.listening) return sendNow()
    // He's working on what you just said: a click that meant "send" mustn't cancel it.
    if (streaming && !voice.speaking && spoken.length === 0) return
    inFlight.current?.abort()
    voice.stop()
    setSpoken([])
    listen()
  }, [begun, hearing.listening, sendNow, streaming, voice, spoken.length, listen])

  const back = useCallback(() => {
    inFlight.current?.abort()
    voice.stop()
    if (hearing.listening) sendNow() // nothing is lost: what you'd said is answered
  }, [voice, hearing.listening, sendNow])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement) return
      if (FORWARD.has(e.key)) forward()
      else if (BACK.has(e.key)) back()
      else if (BLANK.has(e.key)) setDimmed((d) => !d)
      else if (e.key === "/" && begun) setTyping(true)
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [forward, back, begun])

  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let made: StageHolo | null = null
    let cancelled = false
    const box = canvas.current?.parentElement
    const observer = new ResizeObserver(([entry]) => made?.resize(entry.contentRect.width, entry.contentRect.height))
    import("./holo").then(({ StageHolo }) => {
      if (cancelled || !canvas.current || !labels.current || !box) return
      made = new StageHolo(canvas.current, labels.current)
      holo.current = made
      const r = box.getBoundingClientRect()
      made.resize(r.width, r.height)
      observer.observe(box)
    })
    return () => {
      cancelled = true
      observer.disconnect()
      made?.dispose()
      holo.current = null
    }
  }, [])
  // The holograms react to what he's doing, and to his voice or yours.
  useEffect(() => {
    const h = holo.current
    if (!h) return
    h.mode = presence
    h.level = presence === "speaking" ? voice.level : presence === "listening" ? hearing.level : () => 0
  })

  // Starting the stage: a click opens the microphone and unlocks his voice, and his engine is woken.
  const begin = async () => {
    setBegun(true)
    setIntro("on")
    setEngine("warming")
    try {
      const health = await api.health()
      setEngine(health.engine === "ok" ? "ok" : "down")
    } catch {
      setEngine("down")
    }
  }

  const introDone = useCallback(() => {
    setIntro("leaving")
    window.setTimeout(() => setIntro("off"), 550)
    voice.say(t.hello)
  }, [voice])

  const status = dimmed
    ? t.dimmed
    : presence === "listening"
      ? t.hearing
      : presence === "thinking"
        ? t.thinking
        : presence === "speaking"
          ? t.speaking
          : hearing.supported
            ? t.waiting
            : t.clickerOnly

  return (
    <main ref={room} className="dark ph-room relative h-svh overflow-hidden bg-background text-foreground">
      <div className={cn("absolute inset-x-0 top-14 bottom-[30%] transition-opacity duration-700", dimmed && "opacity-5")}>
        <canvas ref={canvas} className="h-full w-full" />
        <div ref={labels} className="pointer-events-none absolute inset-0" />
      </div>

      <header
        className={cn(
          "absolute inset-x-0 top-0 z-10 flex items-center justify-between px-6 pt-6 transition-opacity duration-700 md:px-10",
          dimmed && "opacity-0"
        )}
      >
        <Wordmark className="h-5 w-auto md:h-6" />
        {begun && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={cn(
                "size-2 rounded-full bg-brand",
                presence === "idle" ? "opacity-60" : "animate-pulse",
                engine === "down" && "bg-destructive"
              )}
            />
            {engine === "warming" ? t.warming : engine === "down" ? t.cold : status}
          </p>
        )}
      </header>

      <section
        aria-live="polite"
        className={cn(
          "absolute inset-x-0 bottom-24 z-10 mx-auto flex h-[calc(30%-6rem)] max-w-3xl flex-col items-center justify-end overflow-hidden px-8 text-center transition-opacity duration-700",
          dimmed && "opacity-0"
        )}
      >
        {hearing.listening ? (
          <p className="font-heading text-lg font-medium text-muted-foreground md:text-2xl">
            {hearing.interim || "…"}
            <span className="text-brand">|</span>
          </p>
        ) : (
          <>
            <Captions
              spoken={spoken}
              rest={rest}
              className="font-heading text-xl leading-snug font-medium md:text-3xl md:leading-snug"
            />
          </>
        )}
      </section>

      <footer
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-6 transition-opacity duration-700 md:pb-8",
          dimmed && "opacity-0"
        )}
      >
        <button
          type="button"
          data-voice-line
          onClick={forward}
          aria-label={presence === "listening" ? en.controls.stop : presence === "idle" ? en.controls.talk : en.controls.interrupt}
          className="flex h-14 w-full items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:max-w-[620px]"
        >
          <VoiceLine presence={presence} level={voice.level} listenLevel={hearing.level} quiet={hearing.quiet} room={room} />
        </button>
      </footer>

      {typing && (
        <form
          className="absolute inset-x-0 top-20 z-30 mx-auto w-full max-w-xl px-6"
          onSubmit={(e) => {
            e.preventDefault()
            const text = new FormData(e.currentTarget).get("q")?.toString().trim()
            setTyping(false)
            if (text) void send(text)
          }}
        >
          <input
            name="q"
            autoFocus
            autoComplete="off"
            aria-label={t.type}
            placeholder={t.type}
            onKeyDown={(e) => e.key === "Escape" && setTyping(false)}
            className="w-full border-b border-brand/60 bg-transparent py-2 text-lg text-foreground outline-none placeholder:text-muted-foreground"
          />
        </form>
      )}

      {intro !== "off" && <Intro full onDone={introDone} leaving={intro === "leaving"} />}

      {!begun && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-background/60 px-6 text-center">
          {session.isPending ? null : user ? (
            <>
              <Button size="lg" onClick={() => void begin()}>
                {t.begin}
              </Button>
              <p className="max-w-sm text-sm text-muted-foreground">{t.beginHint}</p>
            </>
          ) : (
            <p className="max-w-sm text-muted-foreground">{t.signIn}</p>
          )}
        </div>
      )}
    </main>
  )
}
