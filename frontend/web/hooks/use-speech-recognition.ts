"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { soundsUnfinished } from "@phronesis/shared"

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
  onerror: ((event: { error: string }) => void) | null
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

/** How long a silence means you've finished, by the patience setting. */
export const PATIENCE_MS = { quick: 1200, normal: 2000, patient: 3000 } as const
export type Patience = keyof typeof PATIENCE_MS

/** A pause mid-thought gets this long before he answers. */
const UNFINISHED_MS = 3500

/** Give up if you tap to talk and then say nothing at all. */
const NOTHING_SAID_MS = 8000
/** After you've finished, he still yields if you start again before he answers. */
const GRACE_MS = 6000

export type ListenStage = "off" | "listening" | "pausing" | "finishing"

/**
 * Hearing you, patiently. The browser's own speech recognition turns speech
 * into words, but it decides you've finished after about a second of silence,
 * which cuts people off mid-thought. So it runs continuously, and Phronesis
 * decides when you're done: after your voice has been silent for the patience
 * setting, or much longer when what you've said so far sounds unfinished.
 *
 * The microphone is also measured directly, for two things the recognizer
 * can't give: how loud you are (`level()`, which drives the light), and
 * whether you've started talking again after finishing (`onResume`), which
 * lets you add to your thought before he answers: `onResume` withdraws the
 * request and returns what you'd said, and listening carries on from there.
 */
export function useSpeechRecognition({
  onFinal,
  onResume,
  patience = "normal",
}: {
  onFinal: (text: string) => void
  onResume: () => string | null
  patience?: Patience
}) {
  const supported = useSyncExternalStore(noSubscription, () => recognitionCtor() !== null, () => false)
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState("")
  const [stage, setStage] = useState<ListenStage>("off")

  const recognition = useRef<Recognition | null>(null)
  const heard = useRef("") // final words so far, plus anything carried over
  const pending = useRef("") // words the recognizer hasn't settled yet
  const lastVoice = useRef(0)
  const started = useRef(0)
  const limit = useRef<number>(PATIENCE_MS.normal)
  const finished = useRef(true)
  const graceUntil = useRef(0)
  const voiceRun = useRef(0)

  const stream = useRef<MediaStream | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const samples = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const noiseFloor = useRef(0.02)
  const smoothLevel = useRef(0)

  const callbacks = useRef({ onFinal, onResume, patience })
  useEffect(() => {
    callbacks.current = { onFinal, onResume, patience }
  })

  const text = () => `${heard.current} ${pending.current}`.replace(/\s+/g, " ").trim()

  // Microphone level, 0-1, above the room's background noise.
  const sample = useCallback(() => {
    const node = analyser.current
    const data = samples.current
    if (!node || !data) return 0
    node.getByteTimeDomainData(data)
    let sum = 0
    for (const v of data) sum += ((v - 128) / 128) ** 2
    const rms = Math.sqrt(sum / data.length)
    // Track the background slowly, so a noisy taxi park doesn't count as talking.
    noiseFloor.current += (Math.min(rms, noiseFloor.current * 1.5 + 0.005) - noiseFloor.current) * 0.01
    const above = Math.max(0, rms - noiseFloor.current * 1.6)
    return Math.min(1, above * 9)
  }, [])

  const openMic = useCallback(async () => {
    if (stream.current) return
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      stream.current = s
      const ctx = new AudioContext()
      const node = ctx.createAnalyser()
      node.fftSize = 512
      ctx.createMediaStreamSource(s).connect(node)
      analyser.current = node
      samples.current = new Uint8Array(node.fftSize)
    } catch {
      // No level meter: recognition still works, the light just won't follow your voice.
    }
  }, [])

  const closeMic = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    analyser.current = null
    samples.current = null
  }, [])

  const finish = useCallback(
    (send: boolean) => {
      if (finished.current) return
      finished.current = true
      const said = text()
      recognition.current?.abort()
      recognition.current = null
      setListening(false)
      setInterim("")
      setStage("off")
      if (send && said) {
        // Keep the microphone open briefly: if you carry on before he answers, he'll let you.
        graceUntil.current = performance.now() + GRACE_MS
        callbacks.current.onFinal(said)
      } else {
        graceUntil.current = 0
        closeMic()
      }
    },
    [closeMic]
  )

  const begin = useCallback(
    (carryOver = "") => {
      const Ctor = recognitionCtor()
      if (!Ctor || !finished.current) return
      finished.current = false
      heard.current = carryOver
      pending.current = ""
      graceUntil.current = 0
      started.current = lastVoice.current = performance.now()
      void openMic()

      const run = () => {
        const rec = new Ctor()
        rec.lang = "en-US"
        rec.interimResults = true
        rec.continuous = true
        rec.onresult = (event) => {
          let next = ""
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const r = event.results[i]
            if (r.isFinal) heard.current = `${heard.current} ${r[0].transcript}`
            else next += r[0].transcript
          }
          pending.current = next
          lastVoice.current = performance.now()
          setInterim(text())
        }
        rec.onerror = (e) => {
          if (e.error === "not-allowed" || e.error === "service-not-allowed") finish(false)
        }
        // The browser ends continuous recognition on its own now and then; carry on unless we've finished.
        rec.onend = () => {
          if (finished.current) return
          if (pending.current) {
            heard.current = `${heard.current} ${pending.current}`
            pending.current = ""
          }
          try {
            run()
          } catch {
            finish(true)
          }
        }
        recognition.current = rec
        rec.start()
      }

      setInterim(carryOver)
      setStage("listening")
      setListening(true)
      run()
    },
    [finish, openMic]
  )

  // The patience loop: measures your voice, and decides when you've finished.
  useEffect(() => {
    let frame = 0
    let lastStage: ListenStage = "off"
    const tick = () => {
      const now = performance.now()
      const lvl = sample()
      smoothLevel.current += (lvl - smoothLevel.current) * 0.3

      if (!finished.current) {
        if (lvl > 0.12) lastVoice.current = now
        const said = text()
        limit.current = soundsUnfinished(said) ? UNFINISHED_MS : PATIENCE_MS[callbacks.current.patience]
        const quiet = now - lastVoice.current
        let next: ListenStage = "listening"
        if (!said) {
          if (now - started.current > NOTHING_SAID_MS) finish(false)
        } else if (quiet > limit.current) {
          finish(true)
        } else if (quiet > 600) {
          next = limit.current === UNFINISHED_MS ? "pausing" : "finishing"
        }
        if (next !== lastStage && !finished.current) setStage((lastStage = next))
      } else if (graceUntil.current) {
        // You've finished and he's preparing his answer. Talking again takes the floor back.
        voiceRun.current = lvl > 0.2 ? voiceRun.current + 1 : 0
        if (voiceRun.current > 8) {
          voiceRun.current = 0
          graceUntil.current = 0
          const carryOver = callbacks.current.onResume()
          if (carryOver !== null) begin(carryOver)
        } else if (now > graceUntil.current) {
          graceUntil.current = 0
          closeMic()
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [sample, finish, closeMic, begin])

  useEffect(() => () => closeMic(), [closeMic])

  /** Start listening, optionally continuing from what you'd already said. */
  const start = useCallback((carryOver?: string) => begin(carryOver), [begin])
  /** You tapped: send what you've said now, without waiting. */
  const sendNow = useCallback(() => finish(true), [finish])
  /** He has started answering: stop watching for you to carry on. */
  const endGrace = useCallback(() => {
    if (!graceUntil.current) return
    graceUntil.current = 0
    closeMic()
  }, [closeMic])

  /** 0-1: how far into the silence he is before he takes his turn. */
  const quiet = useCallback(() => {
    if (finished.current || !text()) return 0
    return Math.min(1, Math.max(0, (performance.now() - lastVoice.current - 400) / (limit.current - 400)))
  }, [])
  const level = useCallback(() => smoothLevel.current, [])

  return { supported, listening, interim, stage, start, sendNow, endGrace, level, quiet }
}
