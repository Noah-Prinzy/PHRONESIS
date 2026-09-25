"use client"

import { useCallback, useRef, useState } from "react"
import { api } from "@/lib/api"

/** Play one clip; settles when it ends, fails, or is stopped. */
function play(el: HTMLAudioElement, buffer: ArrayBuffer, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([buffer], { type: "audio/mpeg" }))
    const done = () => {
      el.onended = null
      signal.removeEventListener("abort", done)
      URL.revokeObjectURL(url)
      resolve()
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
 * `level()` is how loud he is right now (0–1), for the voice line.
 */
export function useVoice() {
  const [speaking, setSpeaking] = useState(false)
  const queue = useRef<Promise<ArrayBuffer | null>[]>([])
  const playing = useRef(false)
  const abort = useRef(new AbortController())
  const audio = useRef<HTMLAudioElement | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const samples = useRef<Uint8Array<ArrayBuffer> | null>(null)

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
    setSpeaking(true)
    while (queue.current.length) {
      const buffer = await queue.current.shift()
      if (signal.aborted) return // stop() has already reset everything
      if (buffer) await play(element(), buffer, signal)
      if (signal.aborted) return
    }
    playing.current = false
    setSpeaking(false)
  }, [element])

  const say = useCallback(
    (sentence: string) => {
      queue.current.push(api.speak(sentence, abort.current.signal).catch(() => null))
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
