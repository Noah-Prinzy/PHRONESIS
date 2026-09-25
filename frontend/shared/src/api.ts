import type { ShownKind, Turn } from './conversation'

export type ServiceStatus = 'ok' | 'down' | 'not configured'

export interface Health {
  status: 'ok'
  database: ServiceStatus
  engine: 'ok' | 'down'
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
  return {
    async health(): Promise<Health> {
      const res = await fetchImpl(`${baseUrl}/health`)
      if (!res.ok) throw new Error(`Backend answered ${res.status}`)
      return res.json() as Promise<Health>
    },

    /** Yield his reply fragment by fragment. Throws ReplyInterrupted if it ends early. */
    async *chat(messages: Turn[], name: string | undefined, signal?: AbortSignal): AsyncGenerator<string> {
      const res = await fetchImpl(`${baseUrl}/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Only what the model reads: the apps' display fields stay behind.
        body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), name }),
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
          const parsed = JSON.parse(data) as { delta?: string; error?: string }
          if (parsed.error) throw new ReplyInterrupted(parsed.error)
          if (parsed.delta) yield parsed.delta
        }
      }
      // The stream closed without [DONE]: whatever arrived is only part of the reply.
      throw new ReplyInterrupted('The reply stopped before it finished')
    },

    /** His voice for one sentence, as MP3. */
    async speak(text: string, signal?: AbortSignal): Promise<ArrayBuffer> {
      const res = await fetchImpl(`${baseUrl}/speak`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
        signal,
      })
      if (!res.ok) throw new Error(`Voice failed: ${res.status}`)
      return res.arrayBuffer()
    },

    /**
     * What you said, heard properly from a recording of it (`format`: webm, ogg,
     * mp4...). `draft` is the live recognizer's guess, which helps as a hint.
     */
    async transcribe(audio: Blob, format: string, draft: string, signal?: AbortSignal): Promise<string> {
      const res = await fetchImpl(`${baseUrl}/transcribe?format=${encodeURIComponent(format)}`, {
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
      const res = await fetchImpl(`${baseUrl}/observe?kind=${kind}&format=${encodeURIComponent(format)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'x-context': encodeURIComponent(context) },
        body: media,
        signal,
      })
      if (!res.ok) throw new Error(`Looking failed: ${res.status}`)
      const { observation } = (await res.json()) as { observation: string }
      return observation
    },
  }
}

export type Api = ReturnType<typeof createApi>
