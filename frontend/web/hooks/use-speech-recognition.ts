"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

// The Web Speech API is not in TypeScript's DOM types; this is the part we use.
interface RecognitionResult {
  readonly isFinal: boolean
  readonly 0: { readonly transcript: string }
}
interface RecognitionEvent {
  readonly resultIndex: number
  readonly results: ArrayLike<RecognitionResult>
}
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: RecognitionEvent) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as Record<string, RecognitionCtor | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const noSubscription = () => () => {}

/**
 * Hearing you, on the device: the browser's own speech recognition, so it is
 * instant and sends no audio through our servers. `onFinal` gets what you said
 * once you stop talking.
 */
export function useSpeechRecognition(onFinal: (text: string) => void) {
  const supported = useSyncExternalStore(noSubscription, () => recognitionCtor() !== null, () => false)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState("")
  const recognition = useRef<Recognition | null>(null)
  const onFinalRef = useRef(onFinal)
  useEffect(() => {
    onFinalRef.current = onFinal
  })

  const start = useCallback(() => {
    const Ctor = recognitionCtor()
    if (!Ctor || recognition.current) return
    const rec = new Ctor()
    rec.lang = "en-US"
    rec.interimResults = true
    rec.continuous = false

    let final = ""
    rec.onresult = (event) => {
      let pending = ""
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) final += result[0].transcript
        else pending += result[0].transcript
      }
      setInterim(final + pending)
    }
    rec.onerror = () => {}
    rec.onend = () => {
      recognition.current = null
      setListening(false)
      setInterim("")
      const text = final.trim()
      if (text) onFinalRef.current(text)
    }

    recognition.current = rec
    setListening(true)
    rec.start()
  }, [])

  /** Stop listening and keep what was heard. */
  const stop = useCallback(() => recognition.current?.stop(), [])

  return { supported, listening, interim, start, stop }
}
