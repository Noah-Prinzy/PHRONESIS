import postgres from 'postgres'
import { env } from './env.js'

/** The backend's database connection; null when DATABASE_URL isn't set. */
export const sql = env.databaseUrl ? postgres(env.databaseUrl, { max: 5, connect_timeout: 3 }) : null
