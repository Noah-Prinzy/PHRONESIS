import { createAuthClient } from "better-auth/react"
import { emailOTPClient, phoneNumberClient } from "better-auth/client/plugins"

export const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000"

/** Sign-in lives on the backend; its session cookie comes along with every request. */
export const authClient = createAuthClient({
  baseURL: backendUrl,
  fetchOptions: { credentials: "include" },
  plugins: [emailOTPClient(), phoneNumberClient()],
})
