// One .env at the repo root serves every service. In Docker the variables come
// from docker-compose instead, and the file is absent.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url))
} catch {
  // no .env file: rely on the process environment
}

const port = Number(process.env.BACKEND_PORT ?? 4000)

function emailSettings() {
  const fromEmail = process.env.EMAIL_FROM?.trim() ?? ''
  const fromName = process.env.EMAIL_FROM_NAME?.trim() || 'Phronesis'
  if (process.env.BREVO_API_KEY && fromEmail) {
    return { provider: 'brevo' as const, key: process.env.BREVO_API_KEY, fromEmail, fromName }
  }
  if (process.env.RESEND_API_KEY) {
    return { provider: 'resend' as const, key: process.env.RESEND_API_KEY, fromEmail: fromEmail || 'onboarding@resend.dev', fromName }
  }
  return null
}

export const env = {
  port,
  databaseUrl: process.env.DATABASE_URL ?? '',
  aiEngineUrl: process.env.AI_ENGINE_URL ?? 'http://localhost:8000',
  backendUrl: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
  authSecret: process.env.BETTER_AUTH_SECRET ?? '',
  // The apps allowed to sign in and to send their sign-in cookie here.
  webOrigins: (process.env.WEB_ORIGINS ?? 'http://localhost:3001').split(',').map((s) => s.trim()).filter(Boolean),
  google:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }
      : null,
  // Demo sign-in: any 6-digit code is accepted and nothing is sent. Never in production.
  demoCodes: process.env.AUTH_DEMO_CODES === 'true' && process.env.NODE_ENV !== 'production',
  // Sign-in codes by email: Brevo (BREVO_API_KEY, from the sender address verified there) or
  // Resend (RESEND_API_KEY). Without either, codes print in the log.
  email: emailSettings(),
  // Sign-in codes over WhatsApp; without these, codes print in the log.
  whatsapp:
    process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TOKEN
      ? {
          phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
          token: process.env.WHATSAPP_TOKEN,
          apiVersion: process.env.WHATSAPP_API_VERSION ?? 'v24.0',
          codeTemplate: process.env.WHATSAPP_CODE_TEMPLATE ?? 'phronesis_code',
          codeTemplateLanguage: process.env.WHATSAPP_CODE_TEMPLATE_LANGUAGE ?? 'en',
        }
      : null,
}
