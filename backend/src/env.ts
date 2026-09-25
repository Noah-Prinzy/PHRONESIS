// One .env at the repo root serves every service. In Docker the variables come
// from docker-compose instead, and the file is absent.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url))
} catch {
  // no .env file: rely on the process environment
}

export const env = {
  port: Number(process.env.BACKEND_PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  aiEngineUrl: process.env.AI_ENGINE_URL ?? 'http://localhost:8000',
}
