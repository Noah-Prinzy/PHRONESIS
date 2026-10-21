"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RiGoogleFill, RiLoader4Line, RiMailLine } from "@remixicon/react"
import { en, firstName, toInternational } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { usePartOfDay } from "@/hooks/use-part-of-day"
import { useVoice } from "@/hooks/use-voice"
import { api } from "@/lib/api"
import { authClient, backendUrl } from "@/lib/auth-client"
import { Wordmark } from "./brand"
import type { Arrival } from "./home"
import { Captions, type Spoken } from "./captions"
import { VoiceCarousel, useChooseVoice, useVoicePreview } from "./voice-picker"
import { VoiceLine, type Presence } from "./voice-line"

const t = en.onboarding
const silent = () => 0

/** The name you typed, kept while Google signs you in (the page reloads on the way back). */
const PENDING_NAME = "ph-name"
/** You chose to give your number later; he doesn't ask again until you book. */
export const PHONE_LATER = "ph-phone-later"

type Step = "name" | "method" | "email" | "code" | "phone" | "voice"

/** What he says on arriving at a step. A new object each time, so saying it again is a new turn. */
interface Turn {
  step: Step
  lines: string[]
}

/** Someone already signed in (back from Google, say) who hasn't given a phone number yet. */
export interface Signed {
  name: string
}

let nextId = 0

/** Better Auth's error codes, in his words. */
function explain(error: { code?: string; status?: number }): string {
  const code = error.code ?? ""
  if (!error.status) return t.errors.unreachable
  if (code.includes("EXIST")) return t.errors.taken
  if (code.includes("TOO_MANY") || error.status === 429) return t.errors.tooMany
  if (code.includes("EMAIL")) return t.errors.email
  if (code.includes("PHONE")) return t.errors.phone
  if (code.includes("OTP") || code.includes("CODE")) return t.errors.code
  return t.errors.unreachable
}

function remember(key: string, value: string | null, store: () => Storage) {
  try {
    if (value === null) store().removeItem(key)
    else store().setItem(key, value)
  } catch {
    // storage blocked: nothing to remember
  }
}

function recall(key: string, store: () => Storage): string | null {
  try {
    return store().getItem(key)
  } catch {
    return null
  }
}

const session = () => sessionStorage
const local = () => localStorage

/**
 * Onboarding: he greets you, asks your name, then how you'd like to sign in —
 * Google, or a code by email. Last, your phone number, so garages can confirm
 * bookings; it's only confirmed with a code when you first book.
 *
 * Same room, same voice line as Home (the intro's drop lands on it). There's no
 * "you're all set" here: your last answer hands straight over to Home, whose
 * first words close sign-up and open the conversation in one line.
 */
export function Onboarding({
  ready = true,
  signed,
  onDone,
}: {
  ready?: boolean
  signed?: Signed | null
  onDone: (name: string, arrival: Arrival) => void
}) {
  const day = usePartOfDay()
  // Back from Google: the name you typed before you went beats the one Google has.
  const [pending] = useState(() => (signed ? recall(PENDING_NAME, session) : null))
  const [name, setName] = useState(() => pending ?? (signed ? firstName(signed.name) : ""))
  const [turn, setTurn] = useState<Turn>(() =>
    signed && name
      ? { step: "phone", lines: [t.askPhone(name)] }
      : { step: "name", lines: signed ? [t.askName] : [en.greeting[day], t.intro, t.askName] }
  )
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [draft, setDraft] = useState("")
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const room = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!pending) return
    remember(PENDING_NAME, null, session)
    void authClient.updateUser({ name: pending })
  }, [pending])

  // Sentences whose words have all appeared on screen.
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set())
  const reveal = useCallback((line: Spoken) => {
    setSpoken((s) => [...s, line])
    setTimeout(() => setShown((ids) => new Set(ids).add(line.id)), line.ms)
  }, [])
  const voice = useVoice(useCallback((text: string, ms: number) => reveal({ id: nextId++, text, ms }), [reveal]))
  const { say, stop } = voice

  // The last step: his voice. How you came (number saved, or later) waits until you've chosen.
  const [arrival, setArrival] = useState<Arrival>("signedUp")
  const preview = useVoicePreview()
  const [, chooseVoice] = useChooseVoice()
  const hear = (id: string) => {
    stop()
    setSpoken([])
    void preview.play(id).then((ms) => reveal({ id: nextId++, text: t.voiceIntro, ms }))
  }
  const chosen = (id: string) => {
    preview.stop()
    stop()
    chooseVoice(id)
    onDone(name, arrival)
  }

  // He speaks as he arrives at each step.
  useEffect(() => {
    if (!ready) return
    turn.lines.forEach(say)
    return stop
  }, [ready, turn, say, stop])

  // Google is offered only once the backend has its keys; in demo mode codes are only logged.
  const [google, setGoogle] = useState(false)
  const [demo, setDemo] = useState(false)
  useEffect(() => {
    fetch(`${backendUrl}/auth-config`)
      .then((r) => r.json())
      .then((c: { google?: boolean; demoCodes?: boolean; email?: boolean }) => {
        setGoogle(Boolean(c.google))
        setDemo(!c.email)
      })
      .catch(() => {})
  }, [])

  const go = (step: Step, lines: string[]) => {
    stop()
    setSpoken([])
    setError(null)
    setNote(null)
    setDraft("")
    setTurn({ step, lines })
  }

  // Once he has asked, you answer. Tapping the line skips to the question.
  const finishedAsking = spoken.length >= turn.lines.length && spoken.every((line) => shown.has(line.id)) && !voice.speaking
  // Once asked, it stays asked for this step: hearing a voice's introduction mustn't take the answer away.
  const [askedTurn, setAskedTurn] = useState<Turn | null>(null)
  if (finishedAsking && askedTurn !== turn) setAskedTurn(turn)
  const asked = finishedAsking || askedTurn === turn
  const skip = () => {
    if (asked) return
    stop()
    setSpoken([])
    turn.lines.forEach((text) => reveal({ id: nextId++, text, ms: 0 }))
  }

  const sendCode = async (to: string) => {
    setBusy(true)
    setError(null)
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: to, type: "sign-in" })
    setBusy(false)
    if (error) setError(explain(error))
    return !error
  }

  const google_ = () => {
    remember(PENDING_NAME, name, session)
    void authClient.signIn.social({ provider: "google", callbackURL: window.location.origin + "/" })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = draft.trim()
    if (!value || busy) return

    if (turn.step === "name") {
      const first = firstName(value)
      setName(first)
      if (!signed) return go("method", [t.askMethod(first)])
      setBusy(true)
      await authClient.updateUser({ name: first })
      setBusy(false)
      return go("phone", [t.askPhone(first)])
    }

    if (turn.step === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError(t.errors.email)
      if (!(await sendCode(value))) return
      setEmail(value)
      return go("code", [t.askCode(value)])
    }

    if (turn.step === "code") {
      setBusy(true)
      setError(null)
      // A new account takes the name you gave; an existing one keeps its own.
      const { data, error } = await authClient.signIn.emailOtp({ email, otp: value, name })
      setBusy(false)
      if (error || !data) return setError(error ? explain(error) : t.errors.unreachable)
      const known = firstName(data.user.name) || name
      setName(known)
      const phone = (data.user as { phoneNumber?: string | null }).phoneNumber
      return phone ? onDone(known, "returning") : go("phone", [t.askPhoneAgain])
    }

    if (turn.step === "phone") {
      const number = toInternational(value)
      if (!number) return setError(t.errors.phone)
      setBusy(true)
      setError(null)
      // Saved as given; he confirms it with a code when you first book.
      const saved = await api.me.savePhone(number)
      setBusy(false)
      if (saved !== "saved") return setError(saved === "taken" ? t.errors.taken : t.errors.unreachable)
      setArrival("signedUp")
      return go("voice", [t.askVoice(name)])
    }
  }

  const later = () => {
    remember(PHONE_LATER, "1", local)
    setArrival("later")
    go("voice", [t.askVoice(name)])
  }

  const resend = async () => {
    if (await sendCode(email)) setNote(t.resent)
  }

  const presence: Presence =
    voice.speaking || preview.playing ? "speaking" : busy || (ready && !asked) ? "thinking" : "idle"
  const level = useCallback(() => Math.max(voice.level(), preview.level()), [voice, preview])
  const field = {
    name: { label: t.namePlaceholder, placeholder: t.namePlaceholder, auto: "given-name", mode: "text", go: t.next },
    email: { label: t.emailLabel, placeholder: t.emailPlaceholder, auto: "email", mode: "email", go: t.sendCode },
    code: { label: t.codeLabel, placeholder: t.codePlaceholder, auto: "one-time-code", mode: "numeric", go: t.confirm },
    phone: { label: t.phoneLabel, placeholder: t.phonePlaceholder, auto: "tel-national", mode: "tel", go: t.save },
  } as const
  const input = turn.step in field ? field[turn.step as keyof typeof field] : null

  return (
    <main ref={room} className="ph-room relative flex min-h-svh flex-col">
      <header className="flex h-[calc(4.25rem+env(safe-area-inset-top))] items-center px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] md:h-[calc(4.5rem+env(safe-area-inset-top))] md:px-10 md:pt-[calc(1.75rem+env(safe-area-inset-top))]">
        <Wordmark className="h-5 w-auto text-foreground md:h-6" />
      </header>

      <section
        aria-live="polite"
        className="mx-auto flex w-full flex-1 flex-col justify-end gap-6 px-6 pt-10 pb-8 md:max-w-3xl md:justify-center md:px-14 xl:max-w-[860px]"
      >
        {ready && (
          <Captions
            spoken={spoken}
            rest={false}
            className="text-[1.375rem] leading-snug font-medium md:text-3xl md:leading-snug xl:text-[2.375rem] xl:leading-tight"
          />
        )}

        {asked && turn.step === "voice" && <VoiceCarousel onHear={hear} onChoose={chosen} />}

        {asked && turn.step === "method" && (
          <div className="ph-answer flex flex-col gap-3 md:max-w-md">
            {google && (
              <Button type="button" size="lg" onClick={google_}>
                <RiGoogleFill data-icon="inline-start" />
                {t.google}
              </Button>
            )}
            <Button type="button" variant={google ? "outline" : "default"} size="lg" onClick={() => go("email", [t.askEmail])}>
              <RiMailLine data-icon="inline-start" />
              {t.useEmail}
            </Button>
          </div>
        )}

        {asked && input && (
          <form onSubmit={submit} className="ph-answer flex flex-col gap-4 md:max-w-md">
            <div className="flex items-end gap-3">
              {turn.step === "phone" && (
                <span className="flex h-10 items-center border-b border-input text-base text-muted-foreground">+256</span>
              )}
              <Input
                key={turn.step}
                autoFocus
                type={turn.step === "email" ? "email" : "text"}
                value={draft}
                onChange={(e) => {
                  const v = turn.step === "code" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value
                  setDraft(v)
                  setError(null)
                }}
                aria-label={input.label}
                aria-invalid={Boolean(error) || undefined}
                placeholder={input.placeholder}
                autoComplete={input.auto}
                inputMode={input.mode}
                className="text-lg md:text-lg"
              />
              <Button type="submit" size="lg" disabled={!draft.trim() || busy} aria-busy={busy || undefined}>
                {busy && <RiLoader4Line data-icon="inline-start" className="animate-spin" aria-hidden="true" />}
                {input.go}
              </Button>
            </div>

            {error && <p role="alert" className="ph-note text-sm text-destructive">{error}</p>}
            {note && !error && <p className="ph-note text-sm text-muted-foreground">{note}</p>}
            {turn.step === "code" && !error && (
              <p className="text-sm text-muted-foreground">{demo ? t.demoHint : t.codeHint}</p>
            )}

            {turn.step === "code" && (
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" className="h-11" disabled={busy} onClick={() => void resend()}>
                  {t.resend}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="h-11" disabled={busy} onClick={() => go("email", [t.askEmail])}>
                  {t.changeEmail}
                </Button>
              </div>
            )}

            {turn.step === "phone" && (
              <Button type="button" variant="ghost" size="sm" className="h-11 self-start" disabled={busy} onClick={later}>
                {t.later}
              </Button>
            )}
          </form>
        )}
      </section>

      <footer className="flex flex-col items-center gap-2 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] md:pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <div className="flex w-full items-center justify-center gap-3">
          <span className="size-11 shrink-0" aria-hidden="true" />
          <button
            type="button"
            data-voice-line
            onClick={skip}
            aria-label={en.controls.interrupt}
            className="flex h-14 flex-1 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:max-w-[620px]"
          >
            <VoiceLine presence={presence} level={level} listenLevel={silent} quiet={silent} room={room} />
          </button>
          <span className="size-11 shrink-0" aria-hidden="true" />
        </div>
        <p className="text-xs text-muted-foreground">{presence === "speaking" ? en.voice.skip : " "}</p>
      </footer>
    </main>
  )
}
