import { fetch as expoFetch } from 'expo/fetch'
import * as SecureStore from 'expo-secure-store'
import { createAuthClient } from 'better-auth/react'
import { expoClient } from '@better-auth/expo/client'
import { emailOTPClient } from 'better-auth/client/plugins'
import { createApi } from '@phronesis/shared'

/** The deployed site forwards the backend's paths, so the phone talks to one address for everything. */
export const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://phronesis-web.vercel.app'

/** Sign-in lives on the backend; the phone keeps its session cookie in the secure store. */
export const authClient = createAuthClient({
  baseURL: backendUrl,
  plugins: [expoClient({ scheme: 'phronesis', storagePrefix: 'phronesis', storage: SecureStore }), emailOTPClient()],
})

/**
 * Requests to the backend carry the stored session cookie by hand (a phone has no cookie jar),
 * through expo/fetch, because React Native's own fetch can't stream his replies.
 */
const withSession: typeof fetch = async (url, init) => {
  const cookie = await authClient.getCookie()
  const headers = new Headers(init?.headers)
  if (cookie) headers.set('cookie', cookie)
  const res = await expoFetch(String(url), {
    ...(init as object),
    headers,
    credentials: 'omit',
  } as Parameters<typeof expoFetch>[1])
  return res as unknown as Response
}

export const api = createApi(backendUrl, withSession)
export { withSession }
