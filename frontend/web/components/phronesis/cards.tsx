"use client"

import { useState } from "react"
import {
  RiCalendarLine,
  RiCheckLine,
  RiMapPin2Line,
  RiPhoneLine,
  RiRouteLine,
  RiStarFill,
  RiTimeLine,
} from "@remixicon/react"
import {
  describeCar,
  en,
  formatPhone,
  toInternational,
  ugx,
  whenInKampala,
  type Card,
  type CarFacts,
  type Urgency,
} from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { cn } from "@/lib/utils"

const t = en.cards

type FindingCard = Extract<Card, { type: "finding" }>
type GarageCard = Extract<Card, { type: "garage" }>
type BookingCard = Extract<Card, { type: "booking" }>
type VerifyPhoneCard = Extract<Card, { type: "verify_phone" }>

const label = "text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase"
const box = "ph-answer flex flex-col gap-3 bg-card p-4 ring-1 ring-foreground/5 shadow-xs"

const URGENCY_TONE: Record<Urgency, string> = {
  stop_now: "text-destructive",
  this_week: "text-amber-600 dark:text-amber-400",
  this_month: "text-amber-600 dark:text-amber-400",
  when_convenient: "text-brand",
}

// Where each part sits on the side view, so the finding lights up the right place.
const SPOTS: Record<string, [number, number]> = {
  engine: [78, 56],
  cooling: [36, 58],
  battery_electrical: [60, 50],
  gearbox: [124, 66],
  clutch: [124, 66],
  steering: [112, 50],
  front_brakes: [88, 76],
  front_suspension: [88, 60],
  tyres: [88, 76],
  rear_brakes: [266, 76],
  rear_suspension: [266, 60],
  exhaust: [210, 84],
  fuel_system: [236, 66],
  body: [180, 40],
  interior: [180, 34],
}

/**
 * His car, drawn flat with the problem area lit. A placeholder: the car
 * visuals get their own design pass (the "holographic car").
 */
function CarSketch({ area }: { area?: string }) {
  const spot = area ? SPOTS[area] : undefined
  return (
    <svg viewBox="0 0 326 104" className="h-auto w-full max-w-sm" role="img" aria-label="Your car">
      {spot && (
        <g className="text-brand">
          <circle cx={spot[0]} cy={spot[1]} r="22" fill="currentColor" opacity="0.18" className="animate-pulse" />
          <circle cx={spot[0]} cy={spot[1]} r="6" fill="currentColor" />
        </g>
      )}
      <g fill="none" stroke="currentColor" strokeWidth="1.5" className="text-foreground/55">
        <path d="M18 70 L22 56 Q26 50 40 48 L92 44 L128 22 Q136 18 150 18 L214 18 Q228 18 238 26 L262 44 L296 50 Q308 52 308 62 L308 72 Q308 76 302 76 L286 76 M246 76 L108 76 M68 76 L24 76 Q18 76 18 70 Z" />
        <circle cx="88" cy="76" r="17" />
        <circle cx="266" cy="76" r="17" />
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="1.2" className="text-foreground/35">
        <path d="M134 44 L146 24 L184 24 L184 44 Z M192 44 L192 24 L222 24 Q230 24 236 30 L250 44 Z" />
        <circle cx="88" cy="76" r="6" />
        <circle cx="266" cy="76" r="6" />
      </g>
    </svg>
  )
}

/** Your car, as he knows it: a line under the header. */
export function CarLine({ car }: { car: CarFacts }) {
  return (
    <p className="flex items-baseline gap-2 text-sm">
      <span className={label}>{t.yourCar}</span>
      <span className="font-semibold">{describeCar(car)}</span>
    </p>
  )
}

function Meter({ value }: { value: number }) {
  return (
    <span className="flex w-18 gap-[3px]" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={cn("h-1.5 flex-1", i <= value ? "bg-brand" : "bg-muted")} />
      ))}
    </span>
  )
}

function Finding({ card, sketch }: { card: FindingCard; sketch: boolean }) {
  const confidence = Math.min(5, Math.max(1, Math.round(card.confidence)))
  return (
    <section className={box} aria-label={t.finding}>
      {sketch && <CarSketch area={card.area} />}
      <div className="flex flex-col gap-1">
        <span className={cn(label, "text-brand")}>{t.finding}</span>
        <h3 className="font-heading text-xl leading-tight font-semibold">{card.title}</h3>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <dt className={label}>{t.howSure}</dt>
          <dd className="flex items-center gap-2 text-sm font-semibold">
            <Meter value={confidence} />
            {t.confidence[confidence - 1]}
          </dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className={label}>{t.howSoon}</dt>
          <dd className={cn("text-sm font-semibold", URGENCY_TONE[card.urgency])}>{t.urgency[card.urgency]}</dd>
        </div>
        {card.cost_min_ugx && card.cost_max_ugx ? (
          <div className="col-span-2 flex flex-col gap-1.5">
            <dt className={label}>{t.roughCost}</dt>
            <dd className="text-sm font-semibold">
              {card.cost_min_ugx.toLocaleString("en-US")} – {ugx(card.cost_max_ugx)}
              {card.cost_note && <span className="font-normal text-muted-foreground"> · {card.cost_note}</span>}
            </dd>
          </div>
        ) : null}
      </dl>
      {card.basis && <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">{card.basis}</p>}
    </section>
  )
}

function Garage({ card, onAsk, busy }: { card: GarageCard; onAsk: (text: string) => void; busy: boolean }) {
  const g = card.garage
  const first = g.slots[0]
  return (
    <section className={box} aria-label={t.garage}>
      <div className="flex items-center justify-between gap-2">
        <span className={cn(label, "text-brand")}>{t.garage}</span>
        {g.sample && <span className={cn(label, "bg-muted px-1.5 py-0.5")}>{t.sample}</span>}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="font-heading text-xl font-semibold">{g.name}</h3>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <RiMapPin2Line className="size-3.5" />
          {g.area} · {g.distance_km} km
          <span className="ml-1.5 flex items-center gap-1 text-foreground">
            <RiStarFill className="size-3" /> {g.rating}
          </span>
          ({g.reviews})
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {g.estimate_ugx ? (
          <div className="flex flex-col gap-1">
            <dt className={label}>{t.estimate}</dt>
            <dd className="font-semibold">{ugx(g.estimate_ugx)}</dd>
          </div>
        ) : null}
        {first && (
          <div className="flex flex-col gap-1">
            <dt className={label}>{t.nextFree}</dt>
            <dd className="flex items-center gap-1.5 font-semibold">
              <RiTimeLine className="size-3.5" />
              {whenInKampala(first)}
            </dd>
          </div>
        )}
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">{g.about}</p>
      <div className="flex flex-col gap-2">
        {first && (
          <Button size="lg" disabled={busy} onClick={() => onAsk(t.ask.book(g.name, whenInKampala(first)))}>
            {t.book(whenInKampala(first))}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="lg" className="min-w-0" disabled={busy} onClick={() => onAsk(t.ask.otherTimes)}>
            {t.otherTimes}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="min-w-0"
            disabled={busy}
            onClick={() => onAsk(t.ask.otherGarages)}
          >
            {t.otherGarages}
          </Button>
        </div>
      </div>
    </section>
  )
}

/** A calendar file for the booking, so it lands in your phone's calendar. */
function calendarFile(b: BookingCard["booking"]): string {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  const start = new Date(b.slot)
  const end = new Date(start.getTime() + 2 * 3600_000)
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Phronesis//EN",
    "BEGIN:VEVENT",
    `UID:${b.id}@phronesis`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${b.job} at ${b.garage}`,
    `LOCATION:${b.garage}, ${b.area}, Kampala`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n")
  return URL.createObjectURL(new Blob([ics], { type: "text/calendar" }))
}

function Booked({ card }: { card: BookingCard }) {
  const b = card.booking
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.garage}, ${b.area}, Kampala`)}`
  const rows: [string, string][] = [
    [t.bookedGarage, `${b.garage}, ${b.area}`],
    [t.job, b.job],
    ...(b.estimate_ugx ? [[t.estimate, ugx(b.estimate_ugx)] as [string, string]] : []),
    [t.pay, b.pay],
  ]
  return (
    <section className={box} aria-label={t.booked}>
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center bg-brand/10 text-brand">
          <RiCheckLine className="size-5" />
        </span>
        <div className="flex flex-col gap-0.5">
          <span className={cn(label, "text-brand")}>{t.booked}</span>
          <h3 className="font-heading text-xl font-semibold">{whenInKampala(b.slot)}</h3>
        </div>
      </div>
      <dl className="flex flex-col gap-2 border-t pt-3 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="lg" className="min-w-0" render={<a href={maps} target="_blank" rel="noreferrer" />} nativeButton={false}>
          <RiRouteLine data-icon="inline-start" />
          {t.directions}
        </Button>
        <Button
          variant="outline"
          size="lg"
          className="min-w-0"
          onClick={() => {
            const a = document.createElement("a")
            a.href = calendarFile(b)
            a.download = "phronesis-booking.ics"
            a.click()
          }}
        >
          <RiCalendarLine data-icon="inline-start" />
          {t.calendar}
        </Button>
      </div>
    </section>
  )
}

/**
 * Before your first booking: the number the garage will call, confirmed with a
 * code. Once it is, he's asked to go ahead and book.
 */
function VerifyPhone({ card, onAsk, busy }: { card: VerifyPhoneCard; onAsk: (text: string) => void; busy: boolean }) {
  const saved = card.phone?.replace(/^\+256/, "") ?? ""
  const [number, setNumber] = useState(saved)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [working, setWorking] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const o = en.onboarding

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const phone = toInternational(number)
    if (!phone) return setError(o.errors.phone)
    setWorking(true)
    setError(null)
    // A new number is saved to your account first (not if another account has it).
    const saved = phone === card.phone ? "saved" : await api.me.savePhone(phone)
    if (saved !== "saved") {
      setWorking(false)
      return setError(saved === "taken" ? o.errors.taken : o.errors.unreachable)
    }
    const { error } = await authClient.phoneNumber.sendOtp({ phoneNumber: phone })
    setWorking(false)
    if (error) return setError(o.errors.unreachable)
    setSentTo(phone)
  }

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sentTo || code.length !== 6) return
    setWorking(true)
    setError(null)
    // The number is already yours, so confirming it marks it confirmed; you stay signed in as you are.
    const { error } = await authClient.phoneNumber.verify({ phoneNumber: sentTo, code, disableSession: true })
    setWorking(false)
    if (error) return setError(o.errors.code)
    setDone(true)
    onAsk(t.ask.verified)
  }

  return (
    <section className={box} aria-label={t.verifyPhone}>
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center bg-brand/10 text-brand">
          {done ? <RiCheckLine className="size-5" /> : <RiPhoneLine className="size-5" />}
        </span>
        <div className="flex flex-col gap-0.5">
          <span className={label}>{done ? t.verified : t.verifyPhone}</span>
          <h3 className="font-heading text-xl font-semibold">{sentTo ? formatPhone(sentTo) : o.phoneLabel}</h3>
        </div>
      </div>
      {!done &&
        (sentTo ? (
          <form onSubmit={confirm} className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t.verifySent(formatPhone(sentTo))}</p>
            <div className="flex gap-2">
              <Input
                autoFocus
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  setError(null)
                }}
                aria-label={o.codeLabel}
                placeholder={o.codePlaceholder}
                autoComplete="one-time-code"
                inputMode="numeric"
              />
              <Button type="submit" size="lg" disabled={code.length !== 6 || working || busy}>
                {o.confirm}
              </Button>
            </div>
            <Button type="button" variant="ghost" size="sm" className="self-start" disabled={working} onClick={() => setSentTo(null)}>
              {o.resend}
            </Button>
          </form>
        ) : (
          <form onSubmit={send} className="flex items-end gap-2">
            <span className="flex h-10 items-center text-sm text-muted-foreground">+256</span>
            <Input
              value={number}
              onChange={(e) => {
                setNumber(e.target.value)
                setError(null)
              }}
              aria-label={o.phoneLabel}
              placeholder={o.phonePlaceholder}
              autoComplete="tel-national"
              inputMode="tel"
            />
            <Button type="submit" size="lg" disabled={!number.trim() || working}>
              {o.sendCode}
            </Button>
          </form>
        ))}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </section>
  )
}

/**
 * What he put on screen with his latest reply. The car card isn't drawn: your
 * car shows under the header instead. `onAsk` sends a button's words to him as
 * if you'd said them.
 */
export function Cards({
  cards,
  onAsk,
  busy,
  floating,
  raised = false,
}: {
  cards: Card[]
  onAsk: (text: string) => void
  busy: boolean
  /**
   * Over his hologram the cards float: a glass panel docked on the right of wide screens, a sheet
   * resting on the voice line of a phone that peeks with its headline and opens for the rest.
   */
  floating: boolean
  /** The typing box is open under it (phones): the sheet sits above it. */
  raised?: boolean
}) {
  const [open, setOpen] = useState(false)
  // The hologram fills the room behind Home; the car card shows under the header instead.
  const shown = cards.filter((c) => c.type !== "car" && c.type !== "hologram")
  if (!shown.length) return null
  const list = shown.map((card, i) =>
    card.type === "finding" ? (
      <Finding key={i} card={card} sketch={!floating} />
    ) : card.type === "garage" ? (
      <Garage key={i} card={card} onAsk={onAsk} busy={busy} />
    ) : card.type === "booking" ? (
      <Booked key={i} card={card} />
    ) : card.type === "verify_phone" ? (
      <VerifyPhone key={i} card={card} onAsk={onAsk} busy={busy} />
    ) : null
  )
  if (!floating) return <div className="flex w-full flex-col gap-3 self-stretch xl:text-left">{list}</div>
  return (
    <div
      data-open={open}
      className={cn(
        "ph-answer pointer-events-auto fixed inset-x-2 z-20 flex flex-col gap-2 text-left",
        raised ? "bottom-[calc(10rem+env(safe-area-inset-bottom))]" : "bottom-[calc(6.25rem+env(safe-area-inset-bottom))]",
        "min-[900px]:inset-x-auto min-[900px]:top-1/2 min-[900px]:right-6 min-[900px]:bottom-auto min-[900px]:w-[340px] min-[900px]:-translate-y-1/2",
        // glass over the car
        "[&_section]:bg-black/55 [&_section]:ring-white/10 [&_section]:backdrop-blur-md"
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex flex-col items-center gap-1.5 self-center px-4 pt-1 text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase before:h-1 before:w-10 before:bg-white/30 min-[900px]:hidden"
      >
        {open ? t.hideDetails : t.details}
      </button>
      <div
        className={cn(
          // Phone: newest first, and only its headline until you open it (clipped from the bottom, so the
          // headline is what shows). Wide screens: all of it, in the order he showed them.
          "flex flex-col gap-3 overflow-hidden transition-[max-height] duration-500 ease-[cubic-bezier(.22,.8,.26,1)]",
          open ? "max-h-[58svh] overflow-y-auto" : "max-h-28",
          "min-[900px]:max-h-[72svh] min-[900px]:flex-col-reverse min-[900px]:overflow-y-auto"
        )}
      >
        {[...list].reverse()}
      </div>
    </div>
  )
}
