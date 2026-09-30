import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { env } from './env.js'
import { auth } from './auth/auth.js'
import { sql } from './db.js'
import { me } from './me/routes.js'
import { conversation } from './realtime/conversation.js'

async function databaseStatus(): Promise<'ok' | 'down' | 'not configured'> {
  if (!sql) return 'not configured'
  try {
    await sql`select 1`
    return 'ok'
  } catch {
    return 'down'
  }
}

async function engineStatus(): Promise<'ok' | 'down'> {
  try {
    const res = await fetch(`${env.aiEngineUrl}/health`, { signal: AbortSignal.timeout(3000) })
    return res.ok ? 'ok' : 'down'
  } catch {
    return 'down'
  }
}

const app = new Hono()

// Credentials (the sign-in cookie) need named origins, not "*".
app.use('*', cors({ origin: env.webOrigins, credentials: true }))

// Sign-in: phone number and code, or Google.
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))
// What the apps should offer on the sign-in screen.
app.get('/auth-config', (c) => c.json({ google: env.google !== null, email: env.email !== null, demoCodes: env.demoCodes }))

// The one place every client asks "is Phronesis up?": the backend itself,
// the database it owns, and the AI engine it relays to.
app.get('/health', async (c) => {
  const [database, engine] = await Promise.all([databaseStatus(), engineStatus()])
  return c.json({ status: 'ok', database, engine })
})

app.route('/', conversation)
app.route('/me', me)

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`Phronesis backend on http://localhost:${info.port}`)
})
