import { env } from '../env.js'

/**
 * Sign-in codes by email: through Brevo (free, 300 a day, from one verified sender
 * address) or Resend (needs a verified domain to reach anyone). Without either, or
 * if sending fails, the code is printed in the backend's log.
 */
export async function sendCodeByEmail(email: string, code: string): Promise<void> {
  const mail = env.email
  if (!mail) return logCode(email, code)
  const subject = `${code} is your Phronesis code`
  const text = `Your Phronesis sign-in code is ${code}.\n\nIt works for 5 minutes. If you didn't ask for it, you can ignore this email.`
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#14201c;line-height:1.5">
<p>Your Phronesis sign-in code is</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:12px 0">${code}</p>
<p style="color:#5b6b66">It works for 5 minutes. If you didn't ask for it, you can ignore this email.</p>
</div>`

  const request =
    mail.provider === 'brevo'
      ? fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': mail.key, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: { name: mail.fromName, email: mail.fromEmail },
            to: [{ email }],
            subject,
            textContent: text,
            htmlContent: html,
          }),
          signal: AbortSignal.timeout(10_000),
        })
      : fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${mail.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from: `${mail.fromName} <${mail.fromEmail}>`, to: email, subject, text, html }),
          signal: AbortSignal.timeout(10_000),
        })

  const res = await request.catch((error: unknown) => {
    console.error('Email unreachable:', error)
    return null
  })
  if (!res?.ok) {
    console.error(`Email refused the code (${mail.provider} ${res?.status}):`, await res?.text())
    logCode(email, code)
  }
}

function logCode(email: string, code: string) {
  console.log(`\n  Sign-in code for ${email}: ${code}\n`)
}
