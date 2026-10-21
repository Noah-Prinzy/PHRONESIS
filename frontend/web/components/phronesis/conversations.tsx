"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { RiArrowLeftSLine, RiArrowRightSLine, RiCloseLine, RiLoader4Line, RiQuestionAnswerLine } from "@remixicon/react"
import { en, type ConversationSummary, type Turn } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { api } from "@/lib/api"
import { clock } from "@/lib/media"

const t = en.transcript

/** "Today", "Yesterday", or "12 Sep", in the reader's own time. */
function day(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((start(now) - start(d)) / 86_400_000)
  if (days === 0) return t.today
  if (days === 1) return t.yesterday
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }) })
}

function Transcript({ turns }: { turns: Turn[] }) {
  if (!turns.length) return <p className="text-muted-foreground">{t.empty}</p>
  return (
    <ol className="flex flex-col gap-4">
      {turns.map((turn, i) => (
        <li key={i} className="flex flex-col gap-1">
          <span
            className={`text-[0.625rem] font-semibold tracking-widest uppercase ${turn.role === "user" ? "text-muted-foreground" : "text-brand"}`}
          >
            {turn.role === "user" ? t.you : t.him}
          </span>
          <p className="text-base leading-relaxed">{turn.said ?? turn.content}</p>
          {turn.shown && (
            <p className="text-xs text-muted-foreground">
              {turn.shown.map((m) => (m.seconds ? `${en.show.kinds[m.kind]} ${clock(m.seconds)}` : en.show.kinds[m.kind])).join(" · ")}
            </p>
          )}
        </li>
      ))}
    </ol>
  )
}

/**
 * Conversations: this one as it goes, and every earlier one, newest first, each with the
 * line he remembers it by. Open one to read it again, or carry it on: it comes back into
 * the room, and he remembers it all.
 */
export function Conversations({
  wide,
  history,
  currentId,
  onStartOver,
  onCarryOn,
}: {
  wide: boolean
  history: Turn[]
  /** Read when the panel opens: the conversation in the room, left out of "Earlier". */
  currentId: () => string | null
  onStartOver: () => void
  onCarryOn: (id: string, turns: Turn[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [earlier, setEarlier] = useState<ConversationSummary[] | null>(null)
  const [reading, setReading] = useState<(ConversationSummary & { turns: Turn[] }) | null>(null)

  const load = () => {
    api.me.conversations().then(
      (list) => setEarlier(list.filter((c) => c.id !== currentId())),
      () => setEarlier([])
    )
  }
  // The one you tapped, while it loads; and where the list was, to put you back there after.
  const [opening, setOpening] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const left = useRef<{ id: string; top: number } | null>(null)
  const openOne = (id: string) => {
    if (opening) return
    setOpening(id)
    left.current = { id, top: list.current?.scrollTop ?? 0 }
    api.me
      .conversationById(id)
      .then(setReading, () => {})
      .finally(() => setOpening(null))
  }
  // Back from one: the list as you left it, with the one you read in focus.
  useLayoutEffect(() => {
    const from = left.current
    if (reading || !from || !list.current) return
    list.current.scrollTop = from.top
    list.current.querySelector<HTMLElement>(`[data-id="${from.id}"]`)?.focus({ preventScroll: true })
  }, [reading])

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setReading(null)
        left.current = null
        // Fresh each time it opens; the old list stays put while it slides away.
        if (next) {
          setEarlier(null)
          load()
        }
      }}
    >
      <SheetTrigger render={<Button variant="outline" size="icon-lg" aria-label={en.controls.transcript} />}>
        <RiQuestionAnswerLine />
      </SheetTrigger>
      <SheetContent side={wide ? "right" : "bottom"} showCloseButton={false} className={wide ? "sm:max-w-md" : "max-h-[85svh]"}>
        <div className="flex items-center gap-2 px-6 pt-5 pb-3">
          {reading && (
            <Button variant="ghost" size="icon-lg" aria-label={t.back} onClick={() => setReading(null)}>
              <RiArrowLeftSLine />
            </Button>
          )}
          <SheetTitle className="flex-1">{reading ? day(reading.updated_at) : t.title}</SheetTitle>
          <SheetClose render={<Button variant="ghost" size="icon-lg" aria-label={t.close} />}>
            <RiCloseLine />
          </SheetClose>
        </div>

        {reading ? (
          <>
            <div className="flex flex-col gap-4 overflow-y-auto px-6 pb-6">
              <h3 className="font-heading text-lg font-semibold">{reading.title ?? t.untitled}</h3>
              {reading.summary && <p className="border-l-2 border-brand/60 pl-3 text-sm text-muted-foreground">{reading.summary}</p>}
              <Transcript turns={reading.turns} />
            </div>
            <div className="mt-auto border-t px-6 py-4">
              <Button
                size="lg"
                className="w-full"
                onClick={() => {
                  onCarryOn(reading.id, reading.turns)
                  setOpen(false)
                }}
              >
                {t.carryOn}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div ref={list} className="flex flex-col gap-6 overflow-y-auto px-6 pb-6">
              <section className="flex flex-col gap-3">
                <h3 className="text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">{t.now}</h3>
                <Transcript turns={history} />
              </section>
              <section className="flex flex-col gap-1">
                <h3 className="text-[0.625rem] font-semibold tracking-widest text-muted-foreground uppercase">{t.earlier}</h3>
                {earlier === null && (
                  <div className="flex flex-col" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex min-h-14 flex-col justify-center gap-1.5 border-b py-3 last:border-b-0">
                        <span className="ph-skeleton h-4 w-2/3" />
                        <span className="ph-skeleton h-3 w-1/2" />
                      </div>
                    ))}
                  </div>
                )}
                {earlier && earlier.length === 0 && <p className="py-2 text-sm text-muted-foreground">{t.noEarlier}</p>}
                <ul className="flex flex-col">
                  {earlier?.map((c) => (
                    <li key={c.id} className="border-b last:border-b-0">
                      <button
                        type="button"
                        data-id={c.id}
                        onClick={() => openOne(c.id)}
                        aria-busy={opening === c.id || undefined}
                        className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-3 py-3 text-left transition-colors outline-none focus-visible:bg-muted/40 hover:bg-muted/30 active:bg-muted/50 aria-busy:bg-muted/40"
                      >
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate font-semibold">{c.title ?? t.untitled}</span>
                          <span className="line-clamp-2 text-xs text-muted-foreground">
                            {day(c.updated_at)}
                            {c.summary ? ` · ${c.summary}` : ""}
                          </span>
                        </span>
                        {opening === c.id ? (
                          <RiLoader4Line className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <RiArrowRightSLine className="size-5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            {history.length > 0 && (
              <div className="mt-auto border-t px-6 py-4">
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    onStartOver()
                    setOpen(false)
                  }}
                >
                  {t.startOver}
                </Button>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
