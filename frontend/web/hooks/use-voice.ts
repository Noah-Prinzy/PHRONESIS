"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "@/lib/api"
import { authClient } from "@/lib/auth-client"
import { preferences, usePreference } from "./use-preference"

/** Roughly how long a sentence takes to say, for when there is no audio to measure. */
const readingTime = (text: string) => Math.max(900, text.split(/\s+/).length * 280)

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const id = setTimeout(done, ms)
    function done() {
      clearTimeout(id)
      signal.removeEventListener("abort", done)
      resolve()
    }
    signal.addEventListener("abort", done)
  })

/**
 * Play one clip. Reports its length the moment it starts; settles when it ends,
 * fails, or is stopped, with whether it ever started (the browser can refuse).
 */
function play(el: HTMLAudioElement, clip: Blob, signal: AbortSignal, onStart: (ms: number) => void) {
  return new Promise<boolean>((resolve) => {
    // MP3 or WAV, as his voice service sent it.
    const url = URL.createObjectURL(clip)
    let started = false
    const done = () => {
      el.onended = el.onplaying = null
      signal.removeEventListener("abort", done)
      URL.revokeObjectURL(url)
      resolve(started)
    }
    el.onplaying = () => {
      el.onplaying = null
      started = true
      onStart(Number.isFinite(el.duration) ? el.duration * 1000 : 0)
    }
    el.onended = done
    signal.addEventListener("abort", done)
    el.src = url
    el.play().catch(done)
  })
}

/**
 * His voice. Sentences are voiced as soon as they are finished: each one's
 * audio is fetched straight away and played in order, so he starts speaking
 * while the rest of the reply is still being written.
 *
 * `onSentence(text, ms)` fires as each sentence starts being spoken, with how
 * long it lasts, so the captions can reveal its words in time with his voice.
 * If the voice fails, the sentence is still shown, at reading pace.
 *
 * `level()` is how loud he is right now (0–1), for the voice line and the glow.
 */
export function useVoice(onSentence: (text: string, ms: number) => void) {
  const [speaking, setSpeaking] = useState(false)
  const queue = useRef<{ text: string; audio: Promise<Blob | null> }[]>([])
  const playing = useRef(false)
  const abort = useRef(new AbortController())
  const audio = useRef<HTMLAudioElement | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const samples = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const onSentenceRef = useRef(onSentence)
  useEffect(() => {
    onSentenceRef.current = onSentence
  })
  // With "He speaks aloud" off in Account, sentences come at reading pace, silently.
  const [voicePreference] = usePreference(preferences.voice)
  const quiet = useRef(voicePreference === "off")
  // Which of his voices: the account's choice once signed in (this device follows it).
  const [speaker, setSpeaker] = usePreference(preferences.speaker)
  const chosen = (authClient.useSession().data?.user as { voice?: string | null } | undefined)?.voice
  useEffect(() => {
    if (chosen && chosen !== speaker) setSpeaker(chosen)
  }, [chosen, speaker, setSpeaker])
  const speakerRef = useRef(speaker)
  useEffect(() => {
    quiet.current = voicePreference === "off"
    speakerRef.current = speaker
  })

  const element = useCallback(() => {
    if (audio.current) return audio.current
    const el = new Audio()
    audio.current = el
    try {
      // Measure his loudness. Created on first use, which follows a tap, so browsers allow it.
      const ctx = new AudioContext()
      const node = ctx.createAnalyser()
      node.fftSize = 256
      ctx.createMediaElementSource(el).connect(node)
      node.connect(ctx.destination)
      analyser.current = node
      samples.current = new Uint8Array(node.fftSize)
    } catch {
      // No analyser: he still speaks, the line just moves on its own.
    }
    return el
  }, [])

  const drain = useCallback(async () => {
    if (playing.current) return
    const signal = abort.current.signal
    playing.current = true
    // His voice goes through the analyser's audio context: if the browser started it
    // suspended (no recent tap), he'd play in silence while his words still appeared.
    const ctx = analyser.current?.context
    if (ctx?.state === "suspended") await (ctx as AudioContext).resume().catch(() => {})
    // "Speaking" starts when his voice does, not while the first clip is still loading.
    const begin = (text: string, ms: number) => {
      setSpeaking(true)
      onSentenceRef.current(text, ms)
    }
    while (queue.current.length) {
      const { text, audio: pending } = queue.current.shift()!
      const buffer = await pending
      element() // made on first use, with its analyser
      const context = analyser.current?.context
      if (context?.state === "suspended") await (context as AudioContext).resume().catch(() => {})
      if (signal.aborted) return // stop() has already reset everything
      const voiced = buffer && (await play(element(), buffer, signal, (ms) => begin(text, ms || readingTime(text))))
      if (signal.aborted) return
      if (!voiced) {
        // No voice (it failed, or the browser won't play sound yet): the words still come, at reading pace.
        const ms = readingTime(text)
        begin(text, ms)
        await wait(ms, signal)
      }
      if (signal.aborted) return
    }
    playing.current = false
    setSpeaking(false)
  }, [element])

  const say = useCallback(
    (text: string) => {
      const audio = quiet.current ? Promise.resolve(null) : api.speak(text, abort.current.signal, speakerRef.current).catch(() => null)
      queue.current.push({ text, audio })
      void drain()
    },
    [drain]
  )

  /** Stop mid-word: you interrupted him. */
  const stop = useCallback(() => {
    abort.current.abort()
    abort.current = new AbortController()
    queue.current = []
    audio.current?.pause()
    playing.current = false
    setSpeaking(false)
  }, [])

  const level = useCallback(() => {
    const node = analyser.current
    const data = samples.current
    if (!node || !data || !playing.current) return 0
    node.getByteTimeDomainData(data)
    let peak = 0
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128))
    return Math.min(1, peak / 64)
  }, [])

  return { speaking, say, stop, level }
}
