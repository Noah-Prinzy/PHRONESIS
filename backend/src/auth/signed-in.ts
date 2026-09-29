import { createMiddleware } from 'hono/factory'
import { auth, type Session } from './auth.js'

export type SignedIn = { Variables: { user: Session['user'] } }

/** Only for people who are signed in: everything that costs model time or touches their data. */
export const signedIn = createMiddleware<SignedIn>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: 'Sign in first' }, 401)
  c.set('user', session.user)
  await next()
})

/** How he addresses you: your first name, unless the account is still named after its number. */
export function firstName(name: string): string | undefined {
  if (!name || name.startsWith('+')) return undefined
  return name.trim().split(/\s+/)[0]
}
