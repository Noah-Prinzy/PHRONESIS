"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { RiFileListLine, RiKeyboardLine, RiSendPlaneLine } from "@remixicon/react"
import { en, takeSentences, type Turn } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useSpeechRecognition } from "@/hooks/use-speech-recognition"
import { useVoice } from "@/hooks/use-voice"
import { api } from "@/lib/api"
import { VoiceLine, type Presence } from "./voice-line"

function partOfDay(): keyof typeof en.greeting {
  const h = new Date().getHours()
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening"
}
const noSubscription = () => () => {}

/** Home: him. Everything happens here, in conversation. */
export function Home() {
  const [history, setHistory] = useState<Turn[]>([])
  const [reply, setReply] = useState("")
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState("")
  const inFlight = useRef<AbortController | null>(null)
  const historyRef = useRef(history)
  useEffect(() => {
    historyRef.current = history
  })

  const voice = useVoice()
  // Rendered as "evening" on the server, then the visitor's own time of day.
  const greeting = en.greeting[useSyncExternalStore(noSubscription, partOfDay, () => "evening" as const)]

  const send = useCallback(
    async (text: string) => {
      inFlight.current?.abort()
      voice.stop()
      const controller = new AbortController()
      inFlight.current = controller

      const before = historyRef.current
      const turns: Turn[] = [...before, { role: "user", content: text }]
      setHistory(turns)
      setReply("")
      setError(null)
      setStreaming(true)

      let full = ""
      let unspoken = ""
      try {
        for await (const fragment of api.chat(turns, undefined, controller.signal)) {
          full += fragment
          unspoken += fragment
          setReply(full)
          const { sentences, rest } = takeSentences(unspoken)
          unspoken = rest
          sentences.forEach(voice.say)
        }
        if (unspoken.trim()) voice.say(unspoken.trim())
        setHistory([...turns, { role: "assistant", content: full }])
      } catch {
        if (controller.signal.aborted) {
          // You cut in. What he'd already said stays part of the conversation.
          if (full) setHistory([...turns, { role: "assistant", content: full }])
        } else if (full) {
          setHistory([...turns, { role: "assistant", content: full }])
          setError(en.errors.interrupted)
        } else {
          // Nothing arrived: take your turn back so you can simply try again.
          setHistory(before)
          setReply("")
          setError(en.errors.unreachable)
        }
      } finally {
        if (inFlight.current === controller) {
          inFlight.current = null
          setStreaming(false)
        }
      }
    },
    [voice]
  )

  const hearing = useSpeechRecognition(send)

  const presence: Presence = hearing.listening
    ? "listening"
    : voice.speaking
      ? "speaking"
      : streaming
        ? "thinking"
        : "idle"

  const onLine = () => {
    if (hearing.listening) return hearing.stop()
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
      ? en.voice.listening
      : presence === "speaking"
        ? en.voice.speaking
        : presence === "thinking"
          ? en.voice.thinking
          : hearing.supported
            ? en.voice.tapToTalk
            : en.voice.notSupported

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-xl flex-col px-4 pt-6 pb-6 sm:px-6">
      <header className="flex items-center justify-between">
        <span className="font-heading text-[0.8125rem] font-semibold tracking-[0.18em] text-brand">PHRONESIS</span>
        <Sheet>
          <SheetTrigger render={<Button variant="outline" size="icon-lg" aria-label={en.controls.transcript} />}>
            <RiFileListLine />
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[80svh]">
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
      </header>

      <section aria-live="polite" className="flex flex-1 flex-col justify-center gap-4 py-10">
        {hearing.listening ? (
          <p className="font-heading text-3xl leading-snug font-medium">
            {hearing.interim || <span className="text-muted-foreground">{en.greeting.ask}</span>}
            <span className="text-brand">|</span>
          </p>
        ) : !started ? (
          <>
            <p className="font-heading text-4xl leading-tight font-semibold">{greeting}</p>
            <p className="text-lg text-muted-foreground">{en.greeting.ask}</p>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </>
        ) : (
          <>
            {lastUser && <p className="text-sm leading-relaxed text-muted-foreground">{lastUser.content}</p>}
            <p className="text-xl leading-relaxed font-medium">
              {reply || (streaming ? <span className="text-muted-foreground">…</span> : null)}
            </p>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </>
        )}
      </section>

      {!started && !hearing.listening && (
        <div className="flex flex-col gap-2 pb-5">
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.problem)}>
            {en.suggestions.problem}
          </Button>
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.buy)}>
            {en.suggestions.buy}
          </Button>
        </div>
      )}

      {typing && (
        <form onSubmit={submitDraft} className="flex items-center gap-3 pb-4">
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

      <div className="flex flex-col items-center gap-2">
        <div className="flex w-full items-center gap-3">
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
            onClick={onLine}
            aria-label={
              presence === "listening" ? en.controls.stop : presence === "idle" ? en.controls.talk : en.controls.interrupt
            }
            className="flex h-14 flex-1 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <VoiceLine presence={presence} level={voice.level} />
          </button>
          <span className="size-11" aria-hidden="true" />
        </div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
    </main>
  )
}
