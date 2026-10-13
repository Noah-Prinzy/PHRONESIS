"use client"

import { useEffect, useRef } from "react"

// The Web Speech API is not in TypeScript's DOM types; this is the part we use.
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start(): void
  abort(): void
}
type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as Record<string, RecognitionCtor | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/**
 * How the browser tends to hear "Phronesis" (it isn't a word it knows): "fronesis",
 * "for Nexus", "phonesis"… Anything close enough counts.
 */
export const WAKE = /\b(ph?ro?n[ae]s[iy]s|fro\s?ne(s|x)[iu]s|for\s?ne(s|x)[iu]s|phone\s?sis|pho?nesis|frenesis|fernesis|prone\s?sis|pronesis|for\s?nisi?s)\b/i

/** What came after the wake word ("Phronesis, what are you made of?" gives "what are you made of?"). */
export function afterWake(text: string): string | null {
  const m = WAKE.exec(text)
  if (!m) return null
  return text.slice(m.index + m[0].length).replace(/^[\s,.!?]+/, "")
}

/**
 * Listening for his name while he's idle on stage. The browser's own recognizer runs
 * continuously (restarting whenever it stops on its own); the moment it hears
 * "Phronesis", it stops and hands over what was said after the name, so the turn
 * starts with those words already caught.
 *
 * Only one recognizer can run at a time, so this one stands down whenever
 * `enabled` goes false (while you're talking to him, and while he answers).
 */
export function useWakeWord(enabled: boolean, onWake: (rest: string) => void) {
  const onWakeRef = useRef(onWake)
  useEffect(() => {
    onWakeRef.current = onWake
  })

  useEffect(() => {
    const Ctor = recognitionCtor()
    if (!enabled || !Ctor) return
    let stopped = false
    let current: Recognition | null = null
    let restarts: number[] = []

    const run = () => {
      const rec = new Ctor()
      rec.lang = "en-US"
      rec.interimResults = true
      rec.continuous = true
      rec.onresult = (event) => {
        let text = ""
        for (let i = event.resultIndex; i < event.results.length; i++) text += ` ${event.results[i][0].transcript}`
        const rest = afterWake(text.trim())
        if (rest === null || stopped) return
        stopped = true
        rec.abort()
        onWakeRef.current(rest)
      }
      rec.onerror = (e) => {
        // No microphone, or it was refused: nothing more to listen for.
        if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") stopped = true
      }
      rec.onend = () => {
        if (stopped || current !== rec) return
        // It ends on its own after a silence; listen again, unless it keeps failing at once.
        const now = performance.now()
        restarts = [...restarts.filter((t) => now - t < 5000), now]
        if (restarts.length > 5) return
        try {
          run()
        } catch {
          // gave up: the clicker still works
        }
      }
      current = rec
      rec.start()
    }

    try {
      run()
    } catch {
      // No live recognizer: the clicker still works.
    }
    return () => {
      stopped = true
      current?.abort()
      current = null
    }
  }, [enabled])
}
