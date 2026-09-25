import { createApi } from "@phronesis/shared"
import { backendUrl } from "./auth-client"

export const api = createApi(backendUrl)
