import { cn } from "@/lib/utils"

export interface Spoken {
  id: number
  text: string
  /** How long he takes to say it, so the words can land in time with his voice. */
  ms: number
}

/**
 * One sentence, revealed word by word. Each word's delay is its share of the
 * sentence's length in characters, spread across how long he takes to say it:
 * close enough to his voice to read as in sync, with no timers at all.
 */
export function Sentence({
  text,
  ms = 0,
  state = "current",
  className,
}: {
  text: string
  ms?: number
  state?: "current" | "prev" | "gone"
  className?: string
}) {
  // Non-breaking spaces (as in a phone number) hold their words together.
  const words = text.split(/[^\S\xa0]+/).filter(Boolean)
  const total = words.reduce((n, w) => n + w.length + 1, 0)
  const starts = words.map((_, i) => words.slice(0, i).reduce((n, w) => n + w.length + 1, 0))
  return (
    <p data-state={state} className={cn("ph-sentence m-0", className)}>
      {words.map((word, i) => {
        const delay = total ? (starts[i] / total) * ms * 0.92 : 0
        return (
          <span key={i}>
            {i > 0 && " "}
            <span className="ph-word" style={{ animationDelay: `${Math.round(delay)}ms` }}>
              {word}
            </span>
          </span>
        )
      })}
    </p>
  )
}

/**
 * What he is saying: the sentence being spoken, the one before it stepping
 * back, and the one before that dissolving upwards.
 */
export function Captions({ spoken, rest, className }: { spoken: Spoken[]; rest: boolean; className?: string }) {
  const visible = spoken.slice(-3)
  return (
    <div data-rest={rest || undefined} className={cn("ph-captions flex flex-col gap-3", className)}>
      {visible.map((s, i) => (
        <Sentence
          key={s.id}
          text={s.text}
          ms={s.ms}
          state={i === visible.length - 1 ? "current" : i === visible.length - 2 ? "prev" : "gone"}
        />
      ))}
    </div>
  )
}
