"use client"

import { useSyncExternalStore } from "react"

export type PartOfDay = "morning" | "afternoon" | "evening"

function partOfDay(): PartOfDay {
  const h = new Date().getHours()
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening"
}
const noSubscription = () => () => {}

/** Rendered as "evening" on the server, then the visitor's own time of day. */
export function usePartOfDay(): PartOfDay {
  return useSyncExternalStore(noSubscription, partOfDay, () => "evening" as const)
}
