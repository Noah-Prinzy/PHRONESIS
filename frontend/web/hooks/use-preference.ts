"use client"

import { DEFAULT_VOICE } from "@phronesis/shared"

import { useCallback, useSyncExternalStore } from "react"

/** Preferences kept on this device. They move to the account once there are several devices to sync. */
export const preferences = {
  /** "off": he doesn't speak aloud; his words appear as captions only. */
  voice: { key: "ph-voice", fallback: "on" as "on" | "off" },
  /** "off": the hologram plays without its sound effects. */
  sfx: { key: "ph-sfx", fallback: "on" as "on" | "off" },
  /** Which of his voices (@phronesis/shared VOICES); kept in step with the account's choice. */
  speaker: { key: "ph-speaker", fallback: DEFAULT_VOICE as string },
}

type Preference = (typeof preferences)[keyof typeof preferences]

const changed = "ph-preference"

function read<P extends Preference>(p: P): P["fallback"] {
  try {
    return (localStorage.getItem(p.key) as P["fallback"] | null) ?? p.fallback
  } catch {
    return p.fallback
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange)
  window.addEventListener(changed, onChange)
  return () => {
    window.removeEventListener("storage", onChange)
    window.removeEventListener(changed, onChange)
  }
}

/** A preference and its setter; every screen using it follows along. */
export function usePreference<P extends Preference>(
  p: P
): [P["fallback"], (value: P["fallback"]) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => read(p),
    () => p.fallback
  )
  const set = useCallback(
    (next: P["fallback"]) => {
      try {
        localStorage.setItem(p.key, next)
      } catch {
        // Storage refused (private window): the choice lasts until reload.
      }
      window.dispatchEvent(new Event(changed))
    },
    [p]
  )
  return [value, set]
}
