"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { RiCameraLine, RiCloseLine, RiKeyboardLine, RiSendPlaneLine } from "@remixicon/react"
import { en, takeSentences, withObservations, type Card, type CarFacts, type Shown, type Turn } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { useMediaQuery } from "@/hooks/use-media-query"
import { usePartOfDay, type PartOfDay } from "@/hooks/use-part-of-day"
import { PATIENCE_MS, useSpeechRecognition, type Heard, type Patience } from "@/hooks/use-speech-recognition"
import { useVoice } from "@/hooks/use-voice"
import { api } from "@/lib/api"
import { cn } from "@/lib/utils"
import { MediaProblem, prepare } from "@/lib/media"
import { Account } from "./account"
import { Wordmark } from "./brand"
import { Conversations } from "./conversations"
import { Captions, Sentence, type Spoken } from "./captions"
import { Camera, type CameraMode } from "./camera"
import { CarLine, Cards } from "./cards"
import { Hologram } from "./hologram/hologram"
import { Pinned, ShowSheet, Tray, type Pending } from "./show"
import { VoiceLine, type Presence } from "./voice-line"

/** How you came to Home from onboarding: his first words there close sign-up. */
export type Arrival = "signedUp" | "later" | "returning"
type Greeting = PartOfDay | "again" | "unfinished" | Arrival

/** The day you last opened the app, so a second visit gets a lighter hello. */
const OPENED = "ph-opened"

function openedToday(): boolean {
  try {
    return localStorage.getItem(OPENED) === new Date().toDateString()
  } catch {
    return false
  }
}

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

/** What he noticed in each thing you showed him, as notes for the model; waits for any still being looked at. */
async function observations(shown: Pending[], signal: AbortSignal) {
  const stopped = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))
  const seen = await Promise.race([Promise.all(shown.map((p) => p.seen)), stopped])
  return shown.map((p, i) => ({
    kind: p.kind,
    seen: seen[i] ?? "It couldn't be opened or made out, so you haven't actually seen it.",
  }))
}

/** The conversation as it's saved: recordings and photos stay on this device, so only their kind is kept. */
function forSaving(turns: Turn[]): Turn[] {
  return turns.map((t) => (t.shown ? { ...t, shown: t.shown.map(({ kind, seconds }) => ({ kind, url: "", seconds })) } : t))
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
 * `name` is your first name, when he knows it; `arrival`, how you came here from onboarding.
 *
 * Account opens over this room rather than in place of it (at /account, so
 * Back closes it), so the conversation, his voice and the hologram carry on.
 */
export function Home({ ready = true, name, arrival }: { ready?: boolean; name?: string; arrival?: Arrival }) {
  const [history, setHistory] = useState<Turn[]>([])
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [rest, setRest] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState("")
  // Photos, videos and sounds you've added and not sent yet.
  const [pending, setPending] = useState<Pending[]>([])
  const [showing, setShowing] = useState(false)
  const [capturing, setCapturing] = useState<CameraMode | null>(null)
  const pendingRef = useRef(pending)
  const room = useRef<HTMLElement>(null)
  const inFlight = useRef<AbortController | null>(null)
  // Requests you took back by carrying on talking before he answered.
  const withdrawn = useRef(new WeakSet<AbortController>())
  const [patience] = useState<Patience>(() => (typeof window === "undefined" ? "normal" : readPatience()))
  const historyRef = useRef(history)
  // What he's put on screen with his latest reply, and the car he looks after.
  const [cards, setCards] = useState<Card[]>([])
  const [car, setCar] = useState<CarFacts | null>(null)
  const carRef = useRef(car)
  // The saved conversation this continues, and how many of its turns came from before this visit.
  const conversationId = useRef<string | null>(null)
  const [restored, setRestored] = useState(0)
  useEffect(() => {
    historyRef.current = history
    pendingRef.current = pending
    carRef.current = car
  })

  // Pick up where you left off: your car, and today's conversation (so he remembers it).
  useEffect(() => {
    api.me.car().then(setCar, () => {})
    api.me.conversation().then((saved) => {
      if (!saved || historyRef.current.length) return
      conversationId.current = saved.id
      setHistory(saved.turns)
      setRestored(saved.turns.length)
    }, () => {})
  }, [])

  const save = useCallback((turns: Turn[]) => {
    api.me
      .saveConversation(conversationId.current, forSaving(turns))
      .then((id) => (conversationId.current = id), () => {})
  }, [])

  // A clean slate (for a new problem, or a demonstration): he forgets this conversation, not your car.
  const startOver = () => {
    inFlight.current?.abort()
    voice.stop()
    conversationId.current = null
    setHistory([])
    setRestored(0)
    setCards([])
    setHolo(null)
    setSpoken([])
    setError(null)
  }

  // An earlier conversation, carried on: it comes back into the room and he remembers it all.
  const carryOn = (id: string, turns: Turn[]) => {
    startOver()
    conversationId.current = id
    setHistory(turns)
    setRestored(turns.length)
  }

  const wide = useMediaQuery("(min-width: 768px)")
  // From here up, a card docks beside the car; below, it rests on the voice line as a sheet.
  const roomy = useMediaQuery("(min-width: 900px)")
  // His hologram stays up across replies (later cards float over it) until you close it, start over,
  // or he shows something new. `from` is how many sentences he'd said when it arrived; `done` once
  // that reply is over, so it rests on its last step.
  const [holo, setHolo] = useState<{ card: Extract<Card, { type: "hologram" }>; from: number; done: boolean } | null>(null)
  // Putting the car away: it fades out over the room for a moment before it's gone.
  const [holoLeaving, setHoloLeaving] = useState(false)
  const holoRef = useRef(holo)
  useEffect(() => {
    holoRef.current = holo
  })
  const putAway = useCallback(() => {
    const gone = holoRef.current
    setHoloLeaving(true)
    window.setTimeout(() => {
      // A new one he's shown meanwhile stays.
      setHolo((now) => (now === gone ? null : now))
      setHoloLeaving(false)
    }, 300)
  }, [])
  const stage = useRef<HTMLElement>(null)
  const day = usePartOfDay()
  // One short hello that fits how you arrived: from sign-up, back to an unfinished conversation,
  // a second visit today, or the first (by part of day).
  const [seenToday] = useState(() => typeof window !== "undefined" && openedToday())
  useEffect(() => {
    try {
      localStorage.setItem(OPENED, new Date().toDateString())
    } catch {
      // storage blocked: every visit is the first
    }
  }, [])
  const kind: Greeting = arrival ?? (restored > 0 ? "unfinished" : seenToday ? "again" : day)
  const hello = en.greeting.hello[kind](name)
  const ask = en.greeting.ask[kind]

  // Account, over the room. Its address is /account, so Back (or a link) opens and closes it.
  const accountOpen = usePathname() === "/account"
  const pushedAccount = useRef(false)
  // The tab's title follows the panel (the address changes without a new page, so it isn't updated for us).
  useEffect(() => {
    document.title = accountOpen ? `${en.account.title} · Phronesis` : "Phronesis"
  }, [accountOpen])
  const openAccount = () => {
    pushedAccount.current = true
    window.history.pushState(null, "", "/account")
  }
  const closeAccount = useCallback(() => {
    if (pushedAccount.current) {
      pushedAccount.current = false
      window.history.back()
    } else window.history.replaceState(null, "", "/")
  }, [])

  // Captions follow his voice: a sentence appears when he starts saying it.
  // How many sentences he's said in this reply, and how many before his hologram appeared:
  // the hologram moves on a step with each new sentence.
  const saidRef = useRef(0)
  const [said, setSaid] = useState(0)
  useEffect(() => {
    saidRef.current = said
  })
  const voice = useVoice(
    useCallback((text: string, ms: number) => {
      setRest(false)
      setSpoken((s) => [...s, { id: nextId++, text, ms }].slice(-4))
      setSaid((n) => n + 1)
    }, [setSaid])
  )

  // Straight from onboarding he's been talking, so he says this hello too: it closes sign-up.
  const greeted = useRef(false)
  const { say } = voice
  useEffect(() => {
    if (!ready || !arrival || greeted.current) return
    greeted.current = true
    say(`${hello} ${ask}`)
  }, [ready, arrival, hello, ask, say])

  const send = useCallback(
    async (text: string, heard?: Heard) => {
      inFlight.current?.abort()
      voice.stop()
      const controller = new AbortController()
      inFlight.current = controller

      const before = historyRef.current
      // Anything you'd added goes with this turn.
      const adding = pendingRef.current
      if (adding.length) setPending([])
      const shown: Shown[] = adding.map(({ kind, url, seconds }) => ({ kind, url, seconds }))
      const turn = (said: string, content = said): Turn => ({
        role: "user",
        content,
        said,
        ...(shown.length ? { shown } : {}),
      })
      let turns: Turn[] = [...before, turn(text)]
      setHistory(turns)
      setSpoken([])
      setCards([])
      setHolo((h) => (h ? { ...h, done: true } : h))
      setSaid(0)
      setRest(false)
      setError(null)
      setStreaming(true)

      let full = ""
      let unspoken = ""
      const shownNow: Card[] = []
      const memos: string[] = []
      // His reply as the conversation keeps it: what he said, plus notes on what he did.
      const answer = (): Turn => ({
        role: "assistant",
        content: [full, ...memos].join("\n\n").trim(),
        said: full,
        ...(shownNow.length ? { cards: shownNow } : {}),
      })
      try {
        let said = text
        if (heard) {
          // Your live words show while he hears the recording properly.
          said = await hearProperly(text, heard, controller.signal)
          if (!said) {
            // Neither the live words nor the recording caught anything: say so, don't vanish.
            setHistory(before)
            if (adding.length) setPending((p) => [...adding, ...p])
            setError(en.errors.notHeard)
            return
          }
          turns = [...before, turn(said)]
          setHistory(turns)
        }
        if (adding.length) {
          // He reads what he noticed in what you showed him along with your words.
          turns = [...before, turn(said, withObservations(said, await observations(adding, controller.signal)))]
          setHistory(turns)
        }
        // Hint at the car you have ("my Premio", "my car") and it's there, in its own shape.
        const mine = carRef.current
        if (mine && (said.toLowerCase().includes(mine.model.toLowerCase()) || /\bmy (car|ride|vehicle)\b/i.test(said))) {
          setHolo((now) => now ?? { card: { type: "hologram", car: mine, steps: [{ focus: "whole" }] }, from: saidRef.current, done: false })
        }
        for await (const event of api.chat(turns, name, controller.signal)) {
          if (event.kind === "card") {
            shownNow.push(event.card)
            setCards([...shownNow])
            const card = event.card
            if (card.type === "hologram") setHolo({ card, from: saidRef.current, done: false })
            if (card.type === "car") {
              setCar(card.car)
              // Hint at your car and it's there, in its own shape; a hologram he's already showing stays.
              setHolo((now) => now ?? { card: { type: "hologram", car: card.car, steps: [{ focus: "whole" }] }, from: saidRef.current, done: false })
            }
            continue
          }
          if (event.kind === "memo") {
            memos.push(event.memo)
            continue
          }
          full += event.text
          unspoken += event.text
          const { sentences, rest: remainder } = takeSentences(unspoken)
          unspoken = remainder
          sentences.forEach(voice.say)
        }
        if (unspoken.trim()) voice.say(unspoken.trim())
        const done = [...turns, answer()]
        setHistory(done)
        save(done)
      } catch {
        if (withdrawn.current.has(controller)) {
          // You carried on before he answered: your turn isn't over, so it isn't sent yet.
          setHistory(before)
          if (adding.length) setPending((p) => [...adding, ...p])
        } else if (controller.signal.aborted) {
          // You cut in. What he'd already said (and done) stays part of the conversation.
          if (full || shownNow.length) {
            setHistory([...turns, answer()])
            save([...turns, answer()])
          }
        } else if (full || shownNow.length) {
          setHistory([...turns, answer()])
          save([...turns, answer()])
          setError(en.errors.interrupted)
        } else {
          // Nothing arrived: take your turn back so you can simply try again.
          setHistory(before)
          if (adding.length) setPending((p) => [...adding, ...p])
          setError(en.errors.unreachable)
        }
      } finally {
        if (inFlight.current === controller) {
          inFlight.current = null
          setStreaming(false)
        }
      }
    },
    [voice, name, save]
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
    return last?.role === "user" ? (last.said ?? last.content) : ""
  }, [voice])

  // Something to show him: he starts looking at it straight away, while you talk.
  const addMedia = useCallback(async (file: Blob, seconds?: number) => {
    setError(null)
    let prepared
    try {
      prepared = await prepare(file)
    } catch (err) {
      setError(en.show.errors[err instanceof MediaProblem ? err.reason : "unsupported"])
      return
    }
    const { kind, blob, format } = prepared
    const abort = new AbortController()
    const seen = api.observe(blob, kind, format, "", abort.signal).catch(() => null)
    const url = URL.createObjectURL(blob)
    const item = { id: nextId++, kind, blob, format, url, seconds: prepared.seconds ?? seconds, seen, abort }
    // Kept in the ref at once too, so "Send" straight from the camera takes it along.
    pendingRef.current = [...pendingRef.current, item]
    setPending(pendingRef.current)
  }, [])

  const removeMedia = useCallback((id: number) => {
    const gone = pendingRef.current.find((item) => item.id === id)
    gone?.abort.abort()
    if (gone) URL.revokeObjectURL(gone.url)
    setPending((p) => p.filter((item) => item.id !== id))
  }, [])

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
    // You've just finished and he's working on it (hearing you properly, thinking): a tap
    // that meant "send" mustn't cancel what you said. Once he's speaking, a tap cuts in.
    if (streaming && !voice.speaking && spoken.length === 0) return
    // Tapping while he talks cuts him off and hands you the floor.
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

  // On the car: his hologram fills the room and everything else floats over it.
  const onCar = holo !== null && !holoLeaving
  const floatingCard = cards.some((c) => c.type === "finding" || c.type === "garage" || c.type === "booking")
  // The car sits in the space left free: left of a docked card, above his captions (and a sheet on phones).
  const frame = { dx: roomy && floatingCard ? 190 : 0, dy: roomy ? 110 : floatingCard ? 170 : 120 }

  // Esc puts the car away, the way its ✕ does (panels and sheets close themselves first).
  useEffect(() => {
    if (!onCar) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=dialog]")) putAway()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onCar, putAway])

  // Keep his latest words in view as they arrive.
  useEffect(() => {
    const el = stage.current
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: still ? "auto" : "smooth" })
  }, [spoken.length, cards.length, lastUser])
  // A conversation carried over from earlier stays in the transcript; the screen starts with his greeting.
  const started = history.length > restored || streaming
  // Back to the greeting after a try that didn't go through: it's already been said, so it's simply there.
  const [greetedOnce, setGreetedOnce] = useState(false)
  if (started && !greetedOnce) setGreetedOnce(true)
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
    <main
      ref={room}
      // While he shows your car, Home takes on the dark look whatever the theme: it's light in a dark room.
      className={cn("ph-room relative flex h-svh flex-col overflow-hidden text-foreground", onCar && "dark")}
    >
      {holo && (
        <Hologram
          card={holo.card}
          step={holo.done ? holo.card.steps.length - 1 : Math.max(0, said - holo.from - 1)}
          live={!holo.done && (streaming || voice.speaking)}
          speaking={voice.speaking}
          frame={frame}
          leaving={holoLeaving}
        />
      )}
      <header className="relative z-10 flex items-center justify-between px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] md:px-10 md:pt-[calc(1.75rem+env(safe-area-inset-top))]">
        <Wordmark className="h-5 w-auto text-foreground md:h-6" />
        {/* Straight from onboarding (whose header has only the name), the buttons fade in rather than pop. */}
        <div className={cn("flex items-center gap-2", arrival && "ph-fade-in")}>
          {onCar && (
            <Button variant="outline" size="icon-lg" aria-label={en.cards.closeHologram} onClick={putAway}>
              <RiCloseLine />
            </Button>
          )}
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={en.account.open}
            aria-haspopup="dialog"
            aria-expanded={accountOpen}
            onClick={openAccount}
            className="font-heading text-base font-semibold text-brand"
          >
            {(name ?? "").charAt(0).toUpperCase() || "?"}
          </Button>
          <Sheet open={accountOpen} onOpenChange={(open) => !open && closeAccount()}>
            <SheetContent
              side="right"
              showCloseButton={false}
              // In from the right, where its button is, and back out the same way (see SheetContent).
              className="w-full data-[side=right]:w-full sm:max-w-md data-[side=right]:sm:max-w-md"
            >
              <Account onClose={closeAccount} />
            </SheetContent>
          </Sheet>
          <Conversations
            wide={wide}
            history={history}
            currentId={() => conversationId.current}
            onStartOver={startOver}
            onCarryOn={carryOn}
          />
        </div>
      </header>

      {car && (
        <div className="relative z-10 px-4 pt-3 md:px-10">
          <CarLine car={car} />
        </div>
      )}

      {/* The stage. Phone: lower third. Tablet: left, large. Desktop: centred subtitles. */}
      <section
        ref={stage}
        aria-live="polite"
        // Anchored to the bottom (centred from tablets up), and scrolling within the screen when his
        // cards and words need more room, so the voice line always stays where your thumb is.
        className={cn(
          "relative z-10 mx-auto flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-6 pt-10 pb-8 md:max-w-3xl md:px-14 xl:max-w-[860px] xl:items-center xl:text-center [&>:first-child]:mt-auto md:[&>:last-child]:mb-auto",
          // Over the car: nothing scrolls, his words sit low, and drags reach the car.
          onCar &&
            "pointer-events-none max-w-none overflow-hidden md:max-w-none md:[&>:last-child]:mb-0 xl:max-w-none [&>*]:mx-auto [&>*]:w-full [&>*]:max-w-3xl md:[&>:first-child]:mt-auto",
          // Phones: his words sit above the card resting on the voice line, never under it.
          onCar && floatingCard && !roomy && "pb-36"
        )}
      >
        {!ready ? null : hearing.listening ? (
          <p className="font-heading text-[1.625rem] leading-snug font-medium md:text-4xl xl:text-[2.5rem]">
            {hearing.interim ? (
              <Sentence text={hearing.interim} className="inline" />
            ) : (
              <span className="text-muted-foreground">{en.greeting.listening}</span>
            )}
            <span className="text-brand">|</span>
          </p>
        ) : !started ? (
          <>
            <Sentence
              key={hello}
              text={hello}
              ms={arrival || greetedOnce ? 0 : 400}
              className={cn("font-heading text-4xl leading-tight font-semibold md:text-6xl xl:text-7xl", greetedOnce && "ph-said")}
            />
            <Sentence
              key={ask}
              text={ask}
              ms={arrival ? 500 : 700}
              className={cn("text-lg text-muted-foreground md:text-2xl", greetedOnce && "ph-said")}
            />
            {error && <p className="ph-note text-sm text-destructive">{error}</p>}
          </>
        ) : (
          <>
            {!onCar && <Cards cards={cards} onAsk={(text) => void send(text)} busy={streaming} floating={false} />}
            {lastUser?.shown && !onCar && <Pinned shown={lastUser.shown} />}
            {lastUser && (
              <p className="text-sm leading-relaxed text-muted-foreground md:text-base">
                <span className="mr-2 text-[0.625rem] font-semibold tracking-widest uppercase">{en.transcript.you}</span>
                {(lastUser.said ?? lastUser.content) || "…"}
              </p>
            )}
            <Captions
              spoken={spoken}
              rest={rest}
              className={
                onCar
                  ? // Over the car: subtitles, not a headline, so the car stays in view.
                    "text-lg leading-snug font-medium md:text-2xl md:leading-snug xl:text-center"
                  : "text-[1.375rem] leading-snug font-medium md:text-3xl md:leading-snug xl:text-[2.375rem] xl:leading-tight"
              }
            />
            {error && <p className="ph-note text-sm text-destructive">{error}</p>}
          </>
        )}
      </section>

      {/* Over the car, his cards float on their own: docked right, or a sheet on the voice line. */}
      {onCar && <Cards cards={cards} onAsk={(text) => void send(text)} busy={streaming} floating raised={typing} />}

      {ready && !started && !hearing.listening && pending.length === 0 && (
        // Offered once he's said hello, not before.
        <div
          className="ph-answer relative z-10 mx-auto flex w-full flex-col gap-2 px-4 pb-5 md:max-w-3xl md:flex-row md:px-14 xl:justify-center"
          style={{ animationDelay: greetedOnce ? "0s" : arrival ? "1.4s" : "1.1s" }}
        >
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.problem)}>
            {en.suggestions.problem}
          </Button>
          <Button variant="outline" size="lg" className="justify-start" onClick={() => void send(en.suggestions.buy)}>
            {en.suggestions.buy}
          </Button>
        </div>
      )}

      {pending.length > 0 && (
        <Tray
          items={pending}
          onRemove={removeMedia}
          onSend={() => void send(en.show.justLook)}
          disabled={hearing.listening}
        />
      )}

      {typing && (
        <form onSubmit={submitDraft} className="ph-note relative z-10 mx-auto flex w-full items-center gap-3 px-4 pb-4 md:max-w-2xl">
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

      <footer className="relative z-10 flex flex-col items-center gap-2 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:pb-[calc(2rem+env(safe-area-inset-bottom))]">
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
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={en.show.open}
            aria-haspopup="dialog"
            onClick={() => setShowing(true)}
            className={pending.length ? "border-brand text-brand" : ""}
          >
            <RiCameraLine />
          </Button>
        </div>
        {/* What he's doing (listening, thinking, speaking), for screen readers too. */}
        <p role="status" className="text-xs text-muted-foreground">
          {hint}
        </p>
        <ShowSheet
          open={showing}
          onOpenChange={setShowing}
          side={wide ? "right" : "bottom"}
          onCapture={(mode) => {
            setError(null)
            setCapturing(mode)
          }}
          onPicked={(file) => void addMedia(file)}
        />
        {capturing && (
          <Camera
            mode={capturing}
            onClose={() => setCapturing(null)}
            onUnavailable={() => {
              setCapturing(null)
              setError(en.camera.unavailable)
            }}
            onDone={async (file, seconds, sendNow) => {
              setCapturing(null)
              await addMedia(file, seconds)
              if (sendNow && pendingRef.current.length) void send(en.show.justLook)
            }}
          />
        )}
      </footer>
    </main>
  )
}
