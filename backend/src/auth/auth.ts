import { betterAuth } from 'better-auth'
import { expo } from '@better-auth/expo'
import { emailOTP, phoneNumber } from 'better-auth/plugins'
import { Pool } from 'pg'
import { env } from '../env.js'
import { sendCodeByEmail } from './email.js'
import { sendCodeOnWhatsApp } from './whatsapp.js'

/**
 * Sign-in: Google (almost every Android phone has an account), or a code by
 * email. Your phone number is asked for but only confirmed, with a code, when
 * it first matters: your first garage booking. Accounts live in our own Postgres.
 */
export const auth = betterAuth({
  baseURL: env.backendUrl,
  secret: env.authSecret,
  database: new Pool({ connectionString: env.databaseUrl }),
  // The web apps, and the phone app by its scheme (Expo Go's exp:// too, while developing).
  trustedOrigins: [...env.webOrigins, 'phronesis://', ...(env.demoCodes ? ['exp://'] : [])],
  user: {
    // The voice they chose for him; theirs to change (onboarding, Account).
    additionalFields: { voice: { type: 'string', required: false, input: true } },
  },
  socialProviders: env.google
    ? { google: { clientId: env.google.clientId, clientSecret: env.google.clientSecret } }
    : {},
  plugins: [
    // The phone app: it has no cookies of its own, so this hands them over (see @better-auth/expo).
    expo(),
    emailOTP({
      otpLength: 6,
      expiresIn: 300,
      sendVerificationOTP: ({ email, otp }) => sendCodeByEmail(email, otp),
    }),
    // Confirming your number (at your first booking); older accounts still sign in with it.
    phoneNumber({
      otpLength: 6,
      expiresIn: 300,
      // International format: a plus, the country code, then the number (+256 7XX XXX XXX in Uganda).
      phoneNumberValidator: (n) => /^\+[1-9]\d{7,14}$/.test(n),
      // WhatsApp first. Until it's set up (or if it fails) the code is printed
      // in the backend's log; SMS becomes the fallback once we have a provider.
      sendOTP: async ({ phoneNumber, code }) => {
        if (env.demoCodes) {
          console.log(`\n  Demo sign-in for ${phoneNumber}: any 6-digit code works\n`)
          return
        }
        if (await sendCodeOnWhatsApp(phoneNumber, code)) return
        console.log(`\n  Sign-in code for ${phoneNumber}: ${code}\n`)
      },
      // Demo sign-in (AUTH_DEMO_CODES=true): any 6 digits pass, until WhatsApp codes are live.
      verifyOTP: env.demoCodes ? ({ code }) => /^\d{6}$/.test(code) : undefined,
      // A new number becomes a new account; the name is filled in right after.
      signUpOnVerification: {
        getTempEmail: (n) => `${n.replace(/\D/g, '')}@phone.phronesis.invalid`,
        getTempName: (n) => n,
      },
    }),
  ],
})

export type Session = typeof auth.$Infer.Session
