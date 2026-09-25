import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { env } from '../env.js'

/**
 * Talking to Phronesis. The apps never reach the engine directly: every turn
 * comes through here, which is where sign-in, plans and rate limits will sit.
 * For now it relays the request and streams the engine's answer straight back.
 */
export const conversation = new Hono()

conversation.use('*', bodyLimit({ maxSize: 256 * 1024 }))

async function relay(path: string, body: string, signal: AbortSignal): Promise<Response> {
  try {
    const res = await fetch(`${env.aiEngineUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal,
    })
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
