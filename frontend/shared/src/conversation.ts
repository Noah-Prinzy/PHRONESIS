export interface Turn {
  role: 'user' | 'assistant'
  /** What the model reads: your words, plus notes on anything you showed him. */
  content: string
  /** Only in the apps: your words alone, as shown on screen. */
  said?: string
  /** Only in the apps: what you showed him with this turn. */
  shown?: Shown[]
  /** Only in the apps: what he put on screen with this reply. */
  cards?: Card[]
}

export type Urgency = 'stop_now' | 'this_week' | 'this_month' | 'when_convenient'

export interface CarFacts {
  make: string
  model: string
  year?: number | null
  engine?: string | null
  fuel?: string | null
}

/** Where on the car a hologram step looks. */
export type HoloFocus =
  | 'whole'
  | 'engine'
  | 'cooling'
  | 'gearbox'
  | 'front_brakes'
  | 'rear_brakes'
  | 'front_suspension'
  | 'rear_suspension'
  | 'steering'
  | 'exhaust'
  | 'battery_electrical'
  | 'fuel_system'
  | 'tyres'
  | 'body'
  | 'interior'

/** One beat of a hologram explanation: shown while he says one sentence. */
export interface HoloStep {
  focus: HoloFocus
  label_title?: string | null
  label_detail?: string | null
  tone?: 'info' | 'warn' | 'danger' | null
  /** wheels turning, brakes squeezing, driving along, the engine running */
  motion?: 'none' | 'wheels' | 'brakes' | 'drive' | 'engine' | null
  speed_kmh?: number | null
}

/** Something he puts on screen while he talks. */
export type Card =
  | { type: 'car'; car: CarFacts }
  | { type: 'hologram'; car?: CarFacts | null; steps: HoloStep[] }
  | {
      type: 'finding'
      title: string
      area: string
      /** 1 = a guess, 5 = certain. */
      confidence: number
      urgency: Urgency
      cost_min_ugx?: number | null
      cost_max_ugx?: number | null
      cost_note?: string | null
      basis?: string | null
      car?: CarFacts
    }
  | {
      type: 'garage'
      job: string
      garage: {
        id: string
        name: string
        area: string
        distance_km: number
        rating: number
        reviews: number
        about: string
        /** Made up for demonstrations; not a real business. */
        sample: boolean
        estimate_ugx: number | null
        /** Free times, ISO 8601 with the Kampala offset. */
        slots: string[]
      }
    }
  /** Before the first booking: confirm the number the garage will call, with a code. */
  | { type: 'verify_phone'; phone: string | null }
  | {
      type: 'booking'
      booking: {
        id: string
        garage: string
        area: string
        job: string
        slot: string
        estimate_ugx: number | null
        pay: string
      }
    }

/** "2012 Toyota Premio · 1.8 L petrol" */
export function describeCar(car: CarFacts): string {
  const name = [car.year, car.make, car.model].filter(Boolean).join(' ')
  const detail = [car.engine, car.fuel].filter(Boolean).join(' ')
  return detail ? `${name} · ${detail}` : name
}

/** Kampala time, for garages and bookings: "Tomorrow, 10:00", "Mon 29 Sep, 14:00". */
export function whenInKampala(iso: string, now: Date = new Date()): string {
  const kampala = (d: Date) => new Date(d.getTime() + 3 * 3600_000)
  const at = kampala(new Date(iso))
  const today = kampala(now)
  const dayNumber = (d: Date) => Math.floor(d.getTime() / 86400_000)
  const time = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`
  const days = dayNumber(at) - dayNumber(today)
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Tomorrow, ${time}`
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][at.getUTCDay()]
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][at.getUTCMonth()]
  return `${weekday} ${at.getUTCDate()} ${month}, ${time}`
}

/** 150000 → "150,000 UGX" */
export function ugx(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} UGX`
}

export type ShownKind = 'photo' | 'video' | 'sound'

/** Something you showed him, as the app displays it. */
export interface Shown {
  kind: ShownKind
  /** Where the app can display or play it (an object URL on the web). */
  url: string
  /** How long a video or sound lasts. */
  seconds?: number
}

/** A turn's words plus what he noticed in what you showed him, for the model to read. */
export function withObservations(said: string, observations: { kind: ShownKind; seen: string }[]): string {
  const notes = observations.map((o) => `[What you noticed in the ${o.kind} they showed you: ${o.seen}]`)
  return [said, ...notes].filter(Boolean).join('\n\n')
}

/**
 * Cut finished sentences off the front of streamed text, so each one can be
 * voiced while the rest of the reply is still arriving. A sentence ends at
 * . ! or ? followed by whitespace; "12.6 V" and "180,000" stay whole because
 * nothing follows their punctuation but a digit.
 */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = []
  const boundary = /[.!?…]+["')\]]*\s+/g
  let start = 0
  let match: RegExpExecArray | null
  while ((match = boundary.exec(buffer))) {
    const end = match.index + match[0].length
    const sentence = buffer.slice(start, end).trim()
    if (sentence) sentences.push(sentence)
    start = end
  }
  return { sentences, rest: buffer.slice(start) }
}

/** Words that, when a sentence stops on them, mean the speaker isn't finished. */
const TRAILING = new Set(
  "and but because so or um uh erm like the a an to with when if that then which my of for is was it".split(" ")
)

/**
 * Whether what someone has said so far sounds like they paused mid-thought
 * ("it makes a noise when…", "and then the, um"), so it's worth waiting longer
 * before answering.
 */
export function soundsUnfinished(text: string): boolean {
  const t = text.trim().toLowerCase()
  if (!t) return false
  if (/(,|\.\.\.|…|-)$/.test(t)) return true
  const last = t.replace(/[^a-z' ]/g, " ").trim().split(/\s+/).pop() ?? ""
  return TRAILING.has(last)
}
