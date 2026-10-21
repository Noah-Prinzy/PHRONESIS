"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import {
  RiCheckLine,
  RiCloseLine,
  RiGoogleFill,
  RiPencilLine,
} from "@remixicon/react"
import { describeCar, en, formatPhone, ugx, whenInKampala, type Booking, type Car } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { preferences, usePreference } from "@/hooks/use-preference"
import { api } from "@/lib/api"
import { VoiceList } from "./voice-picker"
import { authClient, backendUrl } from "@/lib/auth-client"

const t = en.account
const themes = ["system", "light", "dark"] as const

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** A row in a settings card: a label on the left, its value or control on the right. */
function Row({
  children,
  className = "",
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={`flex min-h-13 items-center justify-between gap-4 border-b px-4 py-2 last:border-b-0 ${className}`}
    >
      {children}
    </div>
  )
}

const card = "bg-card ring-1 ring-foreground/5 shadow-xs"

/**
 * Account: who you are, how he looks and sounds, how you sign in. Only what is
 * real so far; plans, bookings and history arrive with the things behind them.
 * It opens over Home, in a panel, so closing it puts you back mid-conversation.
 */
export function Account({ onClose }: { onClose: () => void }) {
  const session = authClient.useSession()
  const user = session.data?.user
  const { theme, setTheme } = useTheme()
  const [voice, setVoice] = usePreference(preferences.voice)
  const [sfx, setSfx] = usePreference(preferences.sfx)

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [google, setGoogle] = useState<{ available: boolean; linked: boolean }>(
    { available: false, linked: false }
  )
  // undefined while loading, so a placeholder shows instead of "no car yet" flashing up first.
  const [car, setCar] = useState<Car | null | undefined>(undefined)
  const [bookings, setBookings] = useState<Booking[] | undefined>(undefined)

  useEffect(() => {
    if (!user) return
    api.me.car().then(setCar, () => setCar(null))
    api.me.bookings().then(setBookings, () => setBookings([]))
    Promise.all([
      fetch(`${backendUrl}/auth-config`)
        .then((r) => r.json() as Promise<{ google?: boolean }>)
        .catch(() => ({ google: false })),
      authClient.listAccounts().catch(() => null),
    ]).then(([config, accounts]) =>
      setGoogle({
        available: Boolean(config.google),
        linked: Boolean(accounts?.data?.some((a) => a.providerId === "google")),
      })
    )
  }, [user])

  if (!user) return null

  // Until you tell him your name, a phone account is named after its number.
  const name = user.name.startsWith("+") ? "" : user.name
  const phone = user.phoneNumber ? formatPhone(user.phoneNumber) : null
  // Phone-only accounts carry a stand-in address; only a real one is shown.
  const email = user.email.endsWith(".invalid") ? null : user.email

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault()
    const next = draft.trim()
    if (!next || busy) return
    setBusy(true)
    setError(null)
    const { error } = await authClient.updateUser({ name: next })
    setBusy(false)
    if (error) return setError(t.errors.save)
    setEditing(false)
  }

  const connectGoogle = async () => {
    setError(null)
    const { error } = await authClient.linkSocial({
      provider: "google",
      callbackURL: `${window.location.origin}/account`,
    })
    if (error) setError(t.errors.google)
  }

  const signOut = async () => {
    setBusy(true)
    await authClient.signOut()
    // A fresh start: the app opens again, at onboarding.
    window.location.replace("/")
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] md:px-6">
        <header className="flex items-center justify-between">
          <SheetTitle className="text-2xl tracking-wide">{t.title}</SheetTitle>
          <Button variant="outline" size="icon-lg" aria-label={t.back} onClick={onClose}>
            <RiCloseLine />
          </Button>
        </header>

        {/* You */}
        {editing ? (
          <form onSubmit={saveName} className="flex items-end gap-3">
            <Input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={t.nameLabel}
              autoComplete="name"
              className="text-lg md:text-lg"
            />
            <Button type="submit" size="lg" disabled={!draft.trim() || busy}>
              {t.save}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="lg"
              onClick={() => setEditing(false)}
            >
              {t.cancel}
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-4">
            <div className="flex size-13 shrink-0 items-center justify-center bg-brand/10 font-heading text-xl font-semibold text-brand">
              {(name || "?").charAt(0).toUpperCase()}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-lg font-semibold">
                {name || t.nameLabel}
              </span>
              {phone && (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  {phone}
                  {user.phoneNumberVerified && <RiCheckLine className="size-4 text-brand" aria-label={t.verified} />}
                </span>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t.editName}
              onClick={() => {
                setDraft(name)
                setEditing(true)
              }}
            >
              <RiPencilLine />
            </Button>
          </div>
        )}
        {error && <p className="ph-note -mt-3 text-sm text-destructive">{error}</p>}

        <Section title={t.car}>
          <div className={`${card} flex flex-col gap-1 p-4`}>
            {car === undefined ? (
              <span className="ph-skeleton h-5 w-2/3" aria-hidden="true" />
            ) : car ? (
              <>
                {car.image && (
                  <figure className="-mx-4 -mt-4 mb-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by Wikimedia, credited below */}
                    <img
                      src={car.image.url}
                      alt={t.carPhoto(describeCar(car), Boolean(car.image.generation))}
                      width={car.image.width ?? undefined}
                      height={car.image.height ?? undefined}
                      loading="lazy"
                      className="aspect-[2/1] w-full object-cover"
                    />
                    <figcaption className="px-4 pt-1.5 text-[0.6875rem] text-muted-foreground">
                      {t.photoCredit}{" "}
                      <a href={car.image.page} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {[car.image.author, car.image.license].filter(Boolean).join(" · ")}
                      </a>
                    </figcaption>
                  </figure>
                )}
                <span className="font-semibold">{describeCar(car)}</span>
              </>
            ) : (
              <>
                <span className="font-semibold">{t.noCar}</span>
                <span className="text-sm leading-relaxed text-muted-foreground">
                  {t.noCarHint}
                </span>
              </>
            )}
          </div>
        </Section>

        <Section title={t.bookings}>
          <div className={card}>
            {bookings === undefined ? (
              <div className="flex flex-col gap-2 p-4" aria-hidden="true">
                <span className="ph-skeleton h-4 w-1/2" />
                <span className="ph-skeleton h-3 w-1/3" />
              </div>
            ) : bookings.length === 0 ? (
              <p className="p-4 text-sm leading-relaxed text-muted-foreground">
                {t.noBookings}
              </p>
            ) : (
              bookings.map((b) => (
                <Row key={b.id} className="items-start">
                  <span className="flex flex-col gap-0.5">
                    <span className="font-semibold">{whenInKampala(b.slot)}</span>
                    <span className="text-sm text-muted-foreground">
                      {b.garage}, {b.area}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5 text-right text-sm">
                    <span>{b.job}</span>
                    {b.estimate_ugx ? (
                      <span className="text-muted-foreground">{ugx(b.estimate_ugx)}</span>
                    ) : null}
                  </span>
                </Row>
              ))
            )}
          </div>
        </Section>

        <Section title={t.appearance}>
          <ToggleGroup
            variant="outline"
            spacing={0}
            value={[theme ?? "system"]}
            onValueChange={(v: string[]) => v[0] && setTheme(v[0])}
            aria-label={t.appearance}
            className="w-full"
          >
            {themes.map((key) => (
              <ToggleGroupItem key={key} value={key} className="h-11 flex-1">
                {t.themes[key]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Section>

        <Section title={t.hisVoice}>
          <div className={card}>
            <VoiceList />
          </div>
          <p className="text-xs text-muted-foreground">{t.hisVoiceHint}</p>
        </Section>

        <Section title={t.settings}>
          <div className={card}>
            <Row>
              <label htmlFor="speaks-aloud" className="flex flex-col gap-0.5">
                <span>{t.speaksAloud}</span>
                {voice === "off" && (
                  <span className="text-xs text-muted-foreground">
                    {t.speaksAloudOff}
                  </span>
                )}
              </label>
              <Switch
                id="speaks-aloud"
                checked={voice === "on"}
                onCheckedChange={(on: boolean) => setVoice(on ? "on" : "off")}
              />
            </Row>
            <Row>
              <label htmlFor="sound-effects" className="flex flex-col gap-0.5">
                <span>{t.soundEffects}</span>
                <span className="text-xs text-muted-foreground">{t.soundEffectsHint}</span>
              </label>
              <Switch
                id="sound-effects"
                checked={sfx === "on"}
                onCheckedChange={(on: boolean) => setSfx(on ? "on" : "off")}
              />
            </Row>
            <Row>
              <span>{t.language}</span>
              <span className="text-sm text-muted-foreground">{t.english}</span>
            </Row>
          </div>
        </Section>

        <Section title={t.signingIn}>
          <div className={card}>
            {email && (
              <Row>
                <span>{t.email}</span>
                <span className="min-w-0 truncate text-sm text-muted-foreground">{email}</span>
              </Row>
            )}
            {phone && (
              <Row>
                <span>{t.phone}</span>
                {user.phoneNumberVerified ? (
                  <span className="text-xs font-semibold tracking-widest text-brand uppercase">{t.verified}</span>
                ) : (
                  <span className="text-right text-xs text-muted-foreground">{t.phoneUnconfirmed}</span>
                )}
              </Row>
            )}
            {(google.available || google.linked) && (
              <Row>
                <span className="flex items-center gap-2.5">
                  <RiGoogleFill className="size-4" />
                  {t.google}
                </span>
                {google.linked ? (
                  <span className="text-xs font-semibold tracking-widest text-brand uppercase">
                    {t.connected}
                  </span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void connectGoogle()}
                  >
                    {t.connect}
                  </Button>
                )}
              </Row>
            )}
          </div>
        </Section>

        <Button
          variant="outline"
          size="lg"
          className="mt-4 w-full text-destructive"
          disabled={busy}
          onClick={() => void signOut()}
        >
          {t.signOut}
        </Button>
      </div>
    </div>
  )
}
