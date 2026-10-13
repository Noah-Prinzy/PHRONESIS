import type { Card, ShownKind, Turn } from './conversation'

export type ServiceStatus = 'ok' | 'down' | 'not configured'

export interface Health {
  status: 'ok'
  database: ServiceStatus
  engine: 'ok' | 'down'
}

/** What his reply brings, in order: words to say, cards to show, and notes to keep. */
export type ReplyEvent =
  | { kind: 'words'; text: string }
  | { kind: 'card'; card: Card }
  /** A note on what he showed, remembered or booked; kept in the conversation for his later turns. */
  | { kind: 'memo'; memo: string }

export interface Car {
  make: string
  model: string
  year: number | null
  engine: string | null
  fuel: string | null
  /** A photo of the model from Wikimedia Commons; `author` and `license` must be shown with it. */
  image?: CarImage | null
}

export interface CarImage {
  url: string
  width: number | null
  height: number | null
  author: string | null
  license: string | null
  page: string
  /** Set when the photo is of their car's generation, e.g. "Second generation (T260)". */
  generation?: string | null
}

/** A car's 3D shape for the hologram, made from a photo of its generation (credit it). */
export interface CarShape {
  /** on the web app, e.g. "/cars/toyota-premio-second-generation-t260.glb" */
  url: string
  wheels: { axleFront: number; axleRear: number; halfTrack: number } | null
  /** 1: the front is towards +x; -1: towards -x */
  front: number
  lengthM: number
  generation: string
  /** Set when it is the shape of its kind of car ("suv"), standing in until its own is made. */
  body?: string | null
  credit: { author: string | null; license: string | null; page: string }
}

/** A past conversation as the Conversations panel lists it. */
export interface ConversationSummary {
  id: string
  /** Written by the engine once it has an exchange in it; null until then. */
  title: string | null
  summary: string | null
  updated_at: string
  turns: number
}

export interface Booking {
  id: string
  garage: string
  area: string
  job: string
  slot: string
  estimate_ugx: number | null
}

/** His reply stopped before it finished: the model failed, or the connection dropped. */
export class ReplyInterrupted extends Error {}

type Fetch = typeof fetch

/**
 * The one API client both apps use. Every request goes to the backend, never to
 * the engine directly. Mobile passes expo/fetch, because React Native's own
 * fetch cannot stream a response.
 */
export function createApi(baseUrl: string, fetchImpl: Fetch = fetch) {
  // The sign-in cookie goes with every request: the backend is on its own origin.
  const request: Fetch = (url, init) => fetchImpl(url, { credentials: 'include', ...init })
  const json = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const res = await request(`${baseUrl}${path}`, init)
    if (!res.ok) throw new Error(`Backend answered ${res.status}`)
    return res.json() as Promise<T>
  }

  return {
    async health(): Promise<Health> {
      const res = await request(`${baseUrl}/health`)
      if (!res.ok) throw new Error(`Backend answered ${res.status}`)
      return res.json() as Promise<Health>
    },

    /** Yield his reply as it comes: words, cards, notes. Throws ReplyInterrupted if it ends early. */
    async *chat(
      messages: Turn[],
      name: string | undefined,
      signal?: AbortSignal,
      // "stage": he's co-presenting on stage (the /demo page); "app" otherwise.
      mode: 'app' | 'stage' = 'app'
    ): AsyncGenerator<ReplyEvent> {
      const res = await request(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Only what the model reads: the apps' display fields stay behind.
        body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), name, mode }),
        signal,
      })
      if (!res.ok || !res.body) throw new ReplyInterrupted(`Backend answered ${res.status}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let pending = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true })
        const events = pending.split('\n\n')
        pending = events.pop() ?? ''
        for (const event of events) {
          const data = event.startsWith('data: ') ? event.slice(6) : null
          if (data === null) continue
          if (data === '[DONE]') return
          const parsed = JSON.parse(data) as { delta?: string; card?: Card; memo?: string; error?: string }
          if (parsed.error) throw new ReplyInterrupted(parsed.error)
          if (parsed.delta) yield { kind: 'words', text: parsed.delta }
          if (parsed.card) yield { kind: 'card', card: parsed.card }
          if (parsed.memo) yield { kind: 'memo', memo: parsed.memo }
        }
      }
      // The stream closed without [DONE]: whatever arrived is only part of the reply.
      throw new ReplyInterrupted('The reply stopped before it finished')
    },

    /** His voice for one sentence, as MP3. */
    /** His voice saying `text`, in one of his voices (see voices.ts): MP3 or WAV, typed. */
    async speak(text: string, signal?: AbortSignal, voice?: string): Promise<Blob> {
      const res = await request(`${baseUrl}/speak`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, voice }),
        signal,
      })
      if (!res.ok) throw new Error(`Voice failed: ${res.status}`)
      return res.blob()
    },

    /**
     * What you said, heard properly from a recording of it (`format`: webm, ogg,
     * mp4...). `draft` is the live recognizer's guess, which helps as a hint.
     */
    async transcribe(audio: Blob, format: string, draft: string, signal?: AbortSignal): Promise<string> {
      const res = await request(`${baseUrl}/transcribe?format=${encodeURIComponent(format)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-draft': encodeURIComponent(draft) },
        body: audio,
        signal,
      })
      if (!res.ok) throw new Error(`Hearing failed: ${res.status}`)
      const { text } = (await res.json()) as { text: string }
      return text
    },

    /** What he notices in a photo, video or sound you show him. `context`: what you said about it. */
    async observe(media: Blob, kind: ShownKind, format: string, context = '', signal?: AbortSignal): Promise<string> {
      const res = await request(`${baseUrl}/observe?kind=${kind}&format=${encodeURIComponent(format)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-context': encodeURIComponent(context) },
        body: media,
        signal,
      })
      if (!res.ok) throw new Error(`Looking failed: ${res.status}`)
      const { observation } = (await res.json()) as { observation: string }
      return observation
    },

    /** Your own things: the car he looks after, your bookings, your conversation. */
    me: {
      car: () => json<{ car: Car | null }>('/me/car').then((r) => r.car),
      bookings: () => json<{ bookings: Booking[] }>('/me/bookings').then((r) => r.bookings),
      conversation: () =>
        json<{ conversation: { id: string; turns: Turn[] } | null }>('/me/conversation').then((r) => r.conversation),
      /** Your conversations, newest first. */
      conversations: () =>
        json<{ conversations: ConversationSummary[] }>('/me/conversations').then((r) => r.conversations),
      /** One conversation in full, to read again or carry on. */
      conversationById: (id: string) =>
        json<{ conversation: ConversationSummary & { turns: Turn[] } }>(`/me/conversations/${encodeURIComponent(id)}`).then(
          (r) => r.conversation
        ),
      saveConversation: (id: string | null, turns: Turn[]) =>
        json<{ id: string }>('/me/conversation', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id, turns }),
        }).then((r) => r.id),
      /** The shape his hologram draws for a car; null until one has been made for it. */
      shape: (make: string | null | undefined, model: string, year?: number | null) =>
        json<{ shape: CarShape | null }>(
          `/me/shape?${new URLSearchParams({ make: make ?? '', model, year: year ? String(year) : '' })}`
        ).then((r) => r.shape),
      /** The number garages call, saved as given; it's confirmed with a code at your first booking. */
      async savePhone(phoneNumber: string): Promise<'saved' | 'taken' | 'failed'> {
        const res = await request(`${baseUrl}/me/phone`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ phoneNumber }),
        }).catch(() => null)
        return res?.ok ? 'saved' : res?.status === 409 ? 'taken' : 'failed'
      },
    },
  }
}

export type Api = ReturnType<typeof createApi>
