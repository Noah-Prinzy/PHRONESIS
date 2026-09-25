import { betterAuth } from 'better-auth'
import { phoneNumber } from 'better-auth/plugins'
import { Pool } from 'pg'
import { env } from '../env.js'

/**
 * Sign-in. Everyone signs in with their phone number (garages confirm bookings
 * and mobile money pays through it); Google is a shortcut that still asks for
 * the number afterwards. Accounts live in our own Postgres.
 */
export const auth = betterAuth({
  baseURL: env.backendUrl,
  secret: env.authSecret,
  database: new Pool({ connectionString: env.databaseUrl }),
  trustedOrigins: env.webOrigins,
  socialProviders: env.google
    ? { google: { clientId: env.google.clientId, clientSecret: env.google.clientSecret } }
    : {},
  plugins: [
    phoneNumber({
      otpLength: 6,
      expiresIn: 300,
      // International format: a plus, the country code, then the number (+256 7XX XXX XXX in Uganda).
      phoneNumberValidator: (n) => /^\+[1-9]\d{7,14}$/.test(n),
      // No SMS provider yet: the code is printed here, in the backend's log.
      sendOTP: ({ phoneNumber, code }) => {
        console.log(`\n  Sign-in code for ${phoneNumber}: ${code}\n`)
      },
      // A new number becomes a new account; the name is filled in right after.
      signUpOnVerification: {
        getTempEmail: (n) => `${n.replace(/\D/g, '')}@phone.phronesis.invalid`,
        getTempName: (n) => n,
      },
    }),
  ],
})

export type Session = typeof auth.$Infer.Session
