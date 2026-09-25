import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { env } from '../env.js'

/**
 * Talking to Phronesis. The apps never reach the engine directly: every turn
 * comes through here, which is where sign-in, plans and rate limits will sit.
 * For now it relays the request and streams the engine's answer straight back.
 */
export const conversation = new Hono()

// Turns are small; recordings of what you said are larger.
conversation.use('/chat', bodyLimit({ maxSize: 256 * 1024 }))
conversation.use('/speak', bodyLimit({ maxSize: 256 * 1024 }))
conversation.use('/transcribe', bodyLimit({ maxSize: 2 * 1024 * 1024 }))
conversation.use('/observe', bodyLimit({ maxSize: 20 * 1024 * 1024 }))

async function relay(
  path: string,
  body: string | ArrayBuffer,
  signal: AbortSignal,
  headers: Record<string, string> = { 'content-type': 'application/json' }
): Promise<Response> {
  try {
    const res = await fetch(`${env.aiEngineUrl}${path}`, { method: 'POST', headers, body, signal })
    return new Response(res.body, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      },
    })
  } catch {
    return Response.json({ error: 'The AI engine is not reachable' }, { status: 502 })
  }
}

// If the person interrupts, the app aborts the request and the abort reaches the engine.
conversation.post('/chat', async (c) => relay('/chat', await c.req.text(), c.req.raw.signal))
conversation.post('/speak', async (c) => relay('/speak', await c.req.text(), c.req.raw.signal))

// Media goes to the engine as raw bytes, with its description in the query and headers.
async function relayMedia(c: Context, path: string, query: Record<string, string>, header: string) {
  const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString()
  const value = c.req.header(header)
  return relay(`${path}?${params}`, await c.req.arrayBuffer(), c.req.raw.signal, {
    'content-type': 'application/octet-stream',
    ...(value ? { [header]: value } : {}),
  })
}

// A recording of what you said, for a better transcript than the live one.
conversation.post('/transcribe', (c) => relayMedia(c, '/transcribe', { format: c.req.query('format') ?? 'webm' }, 'x-draft'))

// A photo, video or sound you show him.
conversation.post('/observe', (c) =>
  relayMedia(c, '/observe', { kind: c.req.query('kind') ?? '', format: c.req.query('format') ?? '' }, 'x-context')
)
