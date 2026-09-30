import { env } from '../env.js'

/**
 * Sign-in codes by email, through Resend (free for a few thousand a month).
 * Without a key, the code is printed in the backend's log.
 */
export async function sendCodeByEmail(email: string, code: string): Promise<void> {
  if (!env.email) {
    console.log(`\n  Sign-in code for ${email}: ${code}\n`)
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.email.resendKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.email.from,
      to: email,
      subject: `${code} is your Phronesis code`,
      text: `Your Phronesis sign-in code is ${code}.\n\nIt works for 5 minutes. If you didn't ask for it, you can ignore this email.`,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch((error: unknown) => {
    console.error('Email unreachable:', error)
    return null
  })
  if (!res?.ok) {
    console.error(`Email refused the code (${res?.status}):`, await res?.text())
    console.log(`\n  Sign-in code for ${email}: ${code}\n`)
  }
}
