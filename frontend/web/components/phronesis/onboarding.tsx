"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RiGoogleFill } from "@remixicon/react"
import { en, firstName, formatPhone, toInternational } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { usePartOfDay } from "@/hooks/use-part-of-day"
import { useVoice } from "@/hooks/use-voice"
import { authClient, backendUrl } from "@/lib/auth-client"
import { Wordmark } from "./brand"
import { Captions, type Spoken } from "./captions"
import { VoiceLine, type Presence } from "./voice-line"

const t = en.onboarding
const silent = () => 0

type Step = "name" | "phone" | "code" | "done"

/** What he says on arriving at a step. A new object each time, so saying it again is a new turn. */
interface Turn {
  step: Step
  lines: string[]
}

/** Someone already signed in (with Google) who still needs to add their number. */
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
  if (code.includes("PHONE")) return t.errors.phone
  if (code.includes("OTP") || code.includes("CODE")) return t.errors.code
  return t.errors.unreachable
}

/**
 * Onboarding: he greets you, asks your name, then signs you up in
 * conversation — your phone number, then the code he texts to it. Google is a
 * shortcut for the name; the number is still needed, since garages confirm
 * bookings and mobile money pays through it.
 *
 * Same room, same voice line as Home (the intro's drop lands on it), so when
 * you're done, Home simply takes over.
 */
export function Onboarding({
  ready = true,
  signed,
  onDone,
}: {
  ready?: boolean
  signed?: Signed | null
  onDone: (name: string) => void
}) {
  const day = usePartOfDay()
  const [name, setName] = useState(() => (signed ? firstName(signed.name) : ""))
  const [turn, setTurn] = useState<Turn>(() =>
    signed
      ? { step: "phone", lines: [t.askPhoneAfterGoogle(firstName(signed.name))] }
      : { step: "name", lines: [en.greeting[day], t.intro, t.askName] }
  )
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [draft, setDraft] = useState("")
  const [phone, setPhone] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [google, setGoogle] = useState(false)
  const room = useRef<HTMLElement>(null)

  // Sentences whose words have all appeared on screen.
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set())
  const reveal = useCallback((line: Spoken) => {
    setSpoken((s) => [...s, line])
    setTimeout(() => setShown((ids) => new Set(ids).add(line.id)), line.ms)
  }, [])
  const voice = useVoice(useCallback((text: string, ms: number) => reveal({ id: nextId++, text, ms }), [reveal]))
  const { say, stop } = voice

  // He speaks as he arrives at each step.
  useEffect(() => {
    if (!ready) return
    turn.lines.forEach(say)
    return stop
  }, [ready, turn, say, stop])

  // Google is offered only once the backend has its keys; in demo mode any code works.
  const [demo, setDemo] = useState(false)
  useEffect(() => {
    fetch(`${backendUrl}/auth-config`)
      .then((r) => r.json())
      .then((c: { google?: boolean; demoCodes?: boolean }) => {
        setGoogle(Boolean(c.google))
        setDemo(Boolean(c.demoCodes))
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
  const asked = spoken.length >= turn.lines.length && spoken.every((line) => shown.has(line.id)) && !voice.speaking
  const skip = () => {
    if (asked) return
    stop()
    setSpoken([])
    turn.lines.forEach((text) => reveal({ id: nextId++, text, ms: 0 }))
  }

  const sendCode = async (number: string) => {
    setBusy(true)
    setError(null)
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber: number })
    setBusy(false)
    if (error) setError(explain(error))
    return !error
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = draft.trim()
    if (!value || busy) return

    if (turn.step === "name") {
      const first = firstName(value)
      setName(first)
      return go("phone", [t.askPhone(first)])
    }

    if (turn.step === "phone") {
      const number = toInternational(value)
      if (!number) return setError(t.errors.phone)
      if (!(await sendCode(number))) return
      setPhone(number)
      return go("code", [t.askCode(formatPhone(number))])
    }

    if (turn.step === "code") {
      setBusy(true)
      setError(null)
      const { data, error } = await authClient.phoneNumber.verify({
        phoneNumber: phone,
        code: value,
        // Signed in with Google: add the number to that account instead of making a new one.
        updatePhoneNumber: Boolean(signed),
      })
      if (error || !data) {
        setBusy(false)
        return setError(error ? explain(error) : t.errors.unreachable)
      }
      // A new account is named after its number until you tell it otherwise.
      const isNew = !signed && data.user.name === phone
      if (isNew) await authClient.updateUser({ name })
      setBusy(false)
      const known = isNew || signed ? name : firstName(data.user.name)
      go("done", [isNew || signed ? t.welcome(known) : t.welcomeBack(known)])
      setName(known)
    }
  }

  // Once he has said you're all set, Home takes over.
  useEffect(() => {
    if (turn.step !== "done" || !asked) return
    const id = setTimeout(() => onDone(name), 1200)
    return () => clearTimeout(id)
  }, [turn.step, asked, name, onDone])

  const resend = async () => {
    if (await sendCode(phone)) setNote(t.resent)
  }

  const presence: Presence = voice.speaking ? "speaking" : busy || (ready && !asked) ? "thinking" : "idle"

  return (
    <main ref={room} className="ph-room relative flex min-h-svh flex-col">
      <header className="flex h-[4.25rem] items-center px-4 pt-6 md:h-[4.5rem] md:px-10 md:pt-7">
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

        {asked && turn.step !== "done" && (
          <form onSubmit={submit} className="ph-answer flex flex-col gap-4 md:max-w-md">
            <div className="flex items-end gap-3">
              {turn.step === "phone" && (
                <span className="flex h-10 items-center border-b border-input text-base text-muted-foreground">+256</span>
              )}
              <Input
                key={turn.step}
                autoFocus
                value={draft}
                onChange={(e) => {
                  const v = turn.step === "code" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value
                  setDraft(v)
                  setError(null)
                }}
                aria-label={turn.step === "name" ? t.namePlaceholder : turn.step === "phone" ? t.phoneLabel : t.codeLabel}
                aria-invalid={Boolean(error) || undefined}
                placeholder={
                  turn.step === "name" ? t.namePlaceholder : turn.step === "phone" ? t.phonePlaceholder : t.codePlaceholder
                }
                autoComplete={turn.step === "name" ? "given-name" : turn.step === "phone" ? "tel-national" : "one-time-code"}
                inputMode={turn.step === "name" ? "text" : turn.step === "phone" ? "tel" : "numeric"}
                className="text-lg md:text-lg"
              />
              <Button type="submit" size="lg" disabled={!draft.trim() || busy}>
                {turn.step === "name" ? t.next : turn.step === "phone" ? t.sendCode : t.confirm}
              </Button>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
            {note && !error && <p className="text-sm text-muted-foreground">{note}</p>}
            {turn.step === "code" && demo && !error && <p className="text-sm text-muted-foreground">{t.demoHint}</p>}

            {turn.step === "phone" && google && !signed && (
              <>
                <div className="flex items-center gap-3 text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">
                  <span className="h-px flex-1 bg-border" />
                  {t.or}
                  <span className="h-px flex-1 bg-border" />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() =>
                    void authClient.signIn.social({ provider: "google", callbackURL: window.location.origin + "/" })
                  }
                >
                  <RiGoogleFill data-icon="inline-start" />
                  {t.google}
                </Button>
              </>
            )}

            {turn.step === "code" && (
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void resend()}>
                  {t.resend}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => go("phone", [signed ? t.askPhoneAfterGoogle(name) : t.askPhone(name)])}
                >
                  {t.changeNumber}
                </Button>
              </div>
            )}
          </form>
        )}
      </section>

      <footer className="flex flex-col items-center gap-2 px-4 pb-6 md:pb-8">
        <div className="flex w-full items-center justify-center gap-3">
          <span className="size-11 shrink-0" aria-hidden="true" />
          <button
            type="button"
            data-voice-line
            onClick={skip}
            aria-label={en.controls.interrupt}
            className="flex h-14 flex-1 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:max-w-[620px]"
          >
            <VoiceLine presence={presence} level={voice.level} listenLevel={silent} quiet={silent} room={room} />
          </button>
          <span className="size-11 shrink-0" aria-hidden="true" />
        </div>
        <p className="text-xs text-muted-foreground">{presence === "speaking" ? en.voice.skip : " "}</p>
      </footer>
    </main>
  )
}
