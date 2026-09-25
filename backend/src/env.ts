// One .env at the repo root serves every service. In Docker the variables come
// from docker-compose instead, and the file is absent.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url))
} catch {
  // no .env file: rely on the process environment
}

const port = Number(process.env.BACKEND_PORT ?? 4000)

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
}
