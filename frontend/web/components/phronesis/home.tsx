"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { RiFileListLine, RiKeyboardLine, RiSendPlaneLine } from "@remixicon/react"
import { en, takeSentences, type Turn } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useMediaQuery } from "@/hooks/use-media-query"
import { usePartOfDay } from "@/hooks/use-part-of-day"
import { PATIENCE_MS, useSpeechRecognition, type Heard, type Patience } from "@/hooks/use-speech-recognition"
import { useVoice } from "@/hooks/use-voice"
import { api } from "@/lib/api"
import { Wordmark } from "./brand"
import { Captions, Sentence, type Spoken } from "./captions"
import { VoiceLine, type Presence } from "./voice-line"

/** How long hearing a recording properly may take before the live words are used instead. */
const HEARING_TIMEOUT_MS = 6000

/**
 * What you said, heard properly from the recording; the live words if that
 * fails or takes too long. Throws only if you took the floor back meanwhile.
 */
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

/** After he finishes, his last words stay readable for a moment, then step back. */
const REST_AFTER_MS = 2200

let nextId = 0

/** The patience setting; it moves to Account once that page exists. */
function readPatience(): Patience {
  try {
    const v = localStorage.getItem("ph-patience")
    return v && v in PATIENCE_MS ? (v as Patience) : "normal"
  } catch {
    return "normal"
  }
}

/**
 * Home: him. Everything happens here, in conversation.
 *
 * Phone: his words sit in the lower third, near your thumb. Tablet: larger, to
 * the left, leaving room for what he shows you. Desktop: centred like film
 * subtitles. On every size the room's light and the screen's edge respond to
 * his voice.
 *
 * `ready` is false while the intro plays over it: the page is laid out (the
 * intro's drop lands on this voice line), but his greeting waits for it to end.
 * `name` is your first name, when he knows it.
 */
export function Home({ ready = true, name }: { ready?: boolean; name?: string }) {
  const [history, setHistory] = useState<Turn[]>([])
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [rest, setRest] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState("")
  const room = useRef<HTMLElement>(null)
  const inFlight = useRef<AbortController | null>(null)
  // Requests you took back by carrying on talking before he answered.
  const withdrawn = useRef(new WeakSet<AbortController>())
  const [patience] = useState<Patience>(() => (typeof window === "undefined" ? "normal" : readPatience()))
  const historyRef = useRef(history)
  useEffect(() => {
    historyRef.current = history
  })

  const wide = useMediaQuery("(min-width: 768px)")
  const day = usePartOfDay()
  const greeting = name ? en.greeting.named[day](name) : en.greeting[day]

  // Captions follow his voice: a sentence appears when he starts saying it.
  const voice = useVoice(
    useCallback((text: string, ms: number) => {
      setRest(false)
      setSpoken((s) => [...s, { id: nextId++, text, ms }].slice(-4))
    }, [])
  )

  const send = useCallback(
    async (text: string, heard?: Heard) => {
      inFlight.current?.abort()
      voice.stop()
      const controller = new AbortController()
      inFlight.current = controller

      const before = historyRef.current
      let turns: Turn[] = [...before, { role: "user", content: text }]
      setHistory(turns)
      setSpoken([])
      setRest(false)
      setError(null)
      setStreaming(true)

      let full = ""
      let unspoken = ""
      try {
        if (heard) {
          // Your live words show while he hears the recording properly.
          const said = await hearProperly(text, heard, controller.signal)
          turns = [...before, { role: "user", content: said }]
          setHistory(turns)
        }
        for await (const fragment of api.chat(turns, name, controller.signal)) {
          full += fragment
          unspoken += fragment
          const { sentences, rest: remainder } = takeSentences(unspoken)
          unspoken = remainder
          sentences.forEach(voice.say)
        }
        if (unspoken.trim()) voice.say(unspoken.trim())
        setHistory([...turns, { role: "assistant", content: full }])
      } catch {
        if (withdrawn.current.has(controller)) {
          // You carried on before he answered: your turn isn't over, so it isn't sent yet.
          setHistory(before)
        } else if (controller.signal.aborted) {
          // You cut in. What he'd already said stays part of the conversation.
          if (full) setHistory([...turns, { role: "assistant", content: full }])
        } else if (full) {
          setHistory([...turns, { role: "assistant", content: full }])
          setError(en.errors.interrupted)
        } else {
          // Nothing arrived: take your turn back so you can simply try again.
          setHistory(before)
          setError(en.errors.unreachable)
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

  // You started talking again after finishing, before he'd said a word: withdraw
  // the request and hand back what you'd said, so you carry on from there.
  const resume = useCallback((): string | null => {
    const controller = inFlight.current
    if (!controller) return null
    withdrawn.current.add(controller)
    controller.abort()
    voice.stop()
    setSpoken([])
    const last = historyRef.current.at(-1)
    return last?.role === "user" ? last.content : ""
  }, [voice])

  const hearing = useSpeechRecognition({ onFinal: send, onResume: resume, patience })

  // Once he starts answering, the floor is his: stop watching for you to carry on.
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

  const onLine = () => {
    // While you're talking, a tap means "I'm done": send it now.
    if (hearing.listening) return hearing.sendNow()
    // Tapping while he talks or thinks cuts him off and hands you the floor.
    inFlight.current?.abort()
    voice.stop()
    if (hearing.supported) hearing.start()
    else setTyping(true)
  }

  const submitDraft = (e: React.FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    setDraft("")
    void send(text)
  }

  const lastUser = [...history].reverse().find((t) => t.role === "user")
  const started = history.length > 0 || streaming
  const hint =
    presence === "listening"
      ? hearing.stage === "pausing"
        ? en.voice.pausing
        : hearing.stage === "finishing"
          ? en.voice.finishing
          : en.voice.listening
      : presence === "speaking"
        ? en.voice.speaking
        : presence === "thinking"
          ? en.voice.thinking
          : hearing.supported
            ? en.voice.tapToTalk
            : en.voice.notSupported

  return (
    <main ref={room} className="ph-room relative flex min-h-svh flex-col">
      <header className="flex items-center justify-between px-4 pt-6 md:px-10 md:pt-7">
        <Wordmark className="h-5 w-auto text-foreground md:h-6" />
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={en.account.open}
            render={<Link href="/account" />}
            nativeButton={false}
            className="font-heading text-base font-semibold text-brand"
          >
            {(name ?? "").charAt(0).toUpperCase() || "?"}
          </Button>
          <Sheet>
            <SheetTrigger render={<Button variant="outline" size="icon-lg" aria-label={en.controls.transcript} />}>
              <RiFileListLine />
            </SheetTrigger>
            <SheetContent side={wide ? "right" : "bottom"} className={wide ? "" : "max-h-[80svh]"}>
              <SheetHeader>
                <SheetTitle>{en.transcript.title}</SheetTitle>
              </SheetHeader>
              <ol className="flex flex-col gap-4 overflow-y-auto px-6 pb-8">
                {history.length === 0 && <li className="text-muted-foreground">{en.transcript.empty}</li>}
                {history.map((t, i) => (
                  <li key={i} className="flex flex-col gap-1">
                    <span className="text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">
                      {t.role === "user" ? en.transcript.you : en.transcript.him}
                    </span>
                    <p className="text-base leading-relaxed">{t.content}</p>
                  </li>
                ))}
              </ol>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* The stage. Phone: lower third. Tablet: left, large. Desktop: centred subtitles. */}
      <section
        aria-live="polite"
        className="mx-auto flex w-full flex-1 flex-col justify-end gap-4 px-6 pt-10 pb-8 md:max-w-3xl md:justify-center md:px-14 xl:max-w-[860px] xl:items-center xl:text-center"
      >
        {!ready ? null : hearing.listening ? (
          <p className="font-heading text-[1.625rem] leading-snug font-medium md:text-4xl xl:text-[2.5rem]">
            {hearing.interim ? (
              <Sentence text={hearing.interim} className="inline" />
            ) : (
              <span className="text-muted-foreground">{en.greeting.ask}</span>
            )}
            <span className="text-brand">|</span>
          </p>
        ) : !started ? (
          <>
            <Sentence
              text={greeting}
              ms={400}
              className="font-heading text-4xl leading-tight font-semibold md:text-6xl xl:text-7xl"
            />
            <Sentence text={en.greeting.ask} ms={700} className="text-lg text-muted-foreground md:text-2xl" />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </>
        ) : (
          <>
            {lastUser && (
              <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
                <span className="mr-2 text-[0.625rem] font-semibold tracking-widest uppercase">{en.transcript.you}</span>
                {lastUser.content}
              </p>
            )}
            <Captions
              spoken={spoken}
              rest={rest}
              className="text-[1.375rem] leading-snug font-medium md:text-3xl md:leading-snug xl:text-[2.375rem] xl:leading-tight"
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </>
        )}
      </section>

      {ready && !started && !hearing.listening && (
        <div className="mx-auto flex w-full flex-col gap-2 px-4 pb-5 md:max-w-3xl md:flex-row md:px-14 xl:justify-center">
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.problem)}>
            {en.suggestions.problem}
          </Button>
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.buy)}>
            {en.suggestions.buy}
          </Button>
        </div>
      )}

      {typing && (
        <form onSubmit={submitDraft} className="mx-auto flex w-full items-center gap-3 px-4 pb-4 md:max-w-2xl">
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={en.controls.messagePlaceholder}
            aria-label={en.controls.messagePlaceholder}
            className="text-base"
          />
          <Button type="submit" size="icon-lg" aria-label={en.controls.send} disabled={!draft.trim()}>
            <RiSendPlaneLine />
          </Button>
        </form>
      )}

      <footer className="flex flex-col items-center gap-2 px-4 pb-6 md:pb-8">
        <div className="flex w-full items-center justify-center gap-3">
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={en.controls.type}
            aria-pressed={typing}
            onClick={() => setTyping((v) => !v)}
          >
            <RiKeyboardLine />
          </Button>
          <button
            type="button"
            data-voice-line
            onClick={onLine}
            aria-label={
              presence === "listening" ? en.controls.stop : presence === "idle" ? en.controls.talk : en.controls.interrupt
            }
            className="flex h-14 flex-1 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:max-w-[620px]"
          >
            <VoiceLine presence={presence} level={voice.level} listenLevel={hearing.level} quiet={hearing.quiet} room={room} />
          </button>
          <span className="size-11 shrink-0" aria-hidden="true" />
        </div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </footer>
    </main>
  )
}
