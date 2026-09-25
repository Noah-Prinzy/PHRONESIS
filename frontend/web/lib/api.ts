import { createApi } from "@phronesis/shared"

export const api = createApi(process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000")
