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

/** Hearing works with the live recognizer, or with the microphone and a recording alone. */
function canHear(): boolean {
  if (recognitionCtor()) return true
  return typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia)
}

/** Recognizer errors that won't go away by starting again: stop trying, the recording carries on. */
const LIVE_GIVES_UP = new Set(["network", "audio-capture", "language-not-supported", "service-not-allowed", "not-allowed"])

/**
 * One recognition session's words. Each session's results are read whole every time
 * (not added on), and a result that repeats the one before it plus more (as Android's
 * recognizer does: "my", "my car", "my car is") replaces it rather than following it.
 */
export function sessionWords(results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>) {
  const finals: string[] = []
  let interim = ""
  for (let i = 0; i < results.length; i++) {
    const r = results[i]
    const words = r[0].transcript.trim()
    if (!words) continue
    if (!r.isFinal) {
      interim = `${interim} ${words}`.trim()
      continue
    }
    const prev = finals.at(-1)
    if (prev && words.toLowerCase().startsWith(prev.toLowerCase())) finals[finals.length - 1] = words
    else finals.push(words)
  }
  // The guess in progress can also repeat what's already settled.
  const settled = finals.join(" ")
  if (settled && interim.toLowerCase().startsWith(settled.toLowerCase())) interim = interim.slice(settled.length).trim()
  return { final: settled, interim }
}

const noSubscription = () => () => {}

/** How long a silence means you've finished, by the patience setting. */
export const PATIENCE_MS = { quick: 600, normal: 1000, patient: 2000 } as const
export type Patience = keyof typeof PATIENCE_MS

/** A pause mid-thought gets this long before he answers. */
const UNFINISHED_MS = 2500

/** Give up if you tap to talk and then say nothing at all. */
const NOTHING_SAID_MS = 8000
/** After you've finished, he still yields if you start again before he answers. */
const GRACE_MS = 6000

export type ListenStage = "off" | "listening" | "pausing" | "finishing"

/** A recording of what you said, for hearing it properly once you've finished. */
export interface Recording {
  blob: Blob
  /** The container, as the engine names it: webm, ogg or mp4. */
  format: string
}

/** What you said: the live recognizer's words, and the recording to hear properly. */
export interface Heard {
  /** Words carried over from before you resumed; already heard properly. */
  carryOver: string
  /** The live recognizer's guess at what you said this time. */
  draft: string
  recording: Promise<Recording | null>
}

// Opus at a low bitrate: clear speech, and about 3 KB a second on mobile data.
const RECORDING_TYPES = [
  ["audio/webm;codecs=opus", "webm"],
  ["audio/ogg;codecs=opus", "ogg"],
  ["audio/mp4", "mp4"],
] as const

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
 *
 * The live recognizer often mishears Ugandan English and car talk, so what you
 * say is also recorded; `onFinal` gets the recording along with the live words,
 * and the engine hears it properly before he answers.
 *
 * The recording is what counts. If the live recognizer catches nothing (it's
 * slow, offline, or missing, as in Firefox) but your voice was heard on the
 * microphone, you're still heard: `onFinal` gets empty live words and the
 * recording. Your words are never dropped because the recognizer missed them.
 */
export function useSpeechRecognition({
  onFinal,
  onResume,
  patience = "normal",
}: {
  onFinal: (text: string, heard: Heard) => void
  onResume: () => string | null
  patience?: Patience
}) {
  const supported = useSyncExternalStore(noSubscription, canHear, () => false)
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
  // How long your voice has been heard on the microphone this turn, in frames.
  const voiced = useRef(0)
  // The words before the recognizer's current session (it restarts now and then).
  const sessionBase = useRef("")
  const liveGaveUp = useRef(false)

  const stream = useRef<MediaStream | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const samples = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const noiseFloor = useRef(0.02)
  const smoothLevel = useRef(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const carried = useRef("")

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

  // Record from the moment the microphone is open until you finish.
  const record = useCallback(() => {
    const s = stream.current
    if (!s || finished.current || recorder.current || typeof MediaRecorder === "undefined") return
    const type = RECORDING_TYPES.find(([mime]) => MediaRecorder.isTypeSupported(mime))
    if (!type) return
    try {
      const r = new MediaRecorder(s, { mimeType: type[0], audioBitsPerSecond: 24_000 })
      chunks.current = []
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data)
      }
      r.start()
      recorder.current = r
    } catch {
      // No recording: the live words are used as they are.
    }
  }, [])

  const stopRecording = useCallback((): Promise<Recording | null> => {
    const r = recorder.current
    recorder.current = null
    if (!r || r.state === "inactive") return Promise.resolve(null)
    const format = RECORDING_TYPES.find(([mime]) => mime === r.mimeType)?.[1] ?? "webm"
    return new Promise((resolve) => {
      r.onstop = () => {
        const blob = new Blob(chunks.current, { type: r.mimeType })
        chunks.current = []
        resolve(blob.size ? { blob, format } : null)
      }
      r.stop()
    })
  }, [])

  const closeMic = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    analyser.current = null
    samples.current = null
  }, [])

  // Your voice was on the microphone for at least a moment (about a tenth of a second).
  const spoke = () => voiced.current > 6

  const finish = useCallback(
    (send: boolean) => {
      if (finished.current) return
      finished.current = true
      const said = text()
      const recording = stopRecording()
      recognition.current?.abort()
      recognition.current = null
      setListening(false)
      setInterim("")
      setStage("off")
      // Sent if the recognizer caught words, or if it didn't but your voice was heard:
      // the recording is heard properly either way.
      if (send && (said || spoke())) {
        // Keep the microphone open briefly: if you carry on before he answers, he'll let you.
        graceUntil.current = performance.now() + GRACE_MS
        const carryOver = carried.current
        const draft = said.startsWith(carryOver) ? said.slice(carryOver.length).trim() : said
        callbacks.current.onFinal(said, { carryOver, draft, recording })
      } else {
        graceUntil.current = 0
        closeMic()
      }
    },
    [closeMic, stopRecording]
  )

  const begin = useCallback(
    (carryOver = "") => {
      const Ctor = recognitionCtor()
      if (!finished.current || !canHear()) return
      finished.current = false
      heard.current = carried.current = sessionBase.current = carryOver
      pending.current = ""
      graceUntil.current = 0
      voiced.current = 0
      liveGaveUp.current = false
      started.current = lastVoice.current = performance.now()
      void openMic().then(record)

      let restarts: number[] = []
      const run = () => {
        if (!Ctor) return
        const rec = new Ctor()
        rec.lang = "en-US"
        rec.interimResults = true
        rec.continuous = true
        rec.onresult = (event) => {
          const { final, interim } = sessionWords(event.results)
          heard.current = `${sessionBase.current} ${final}`.trim()
          pending.current = interim
          lastVoice.current = performance.now()
          setInterim(text())
        }
        rec.onerror = (e) => {
          // The microphone itself was refused: there's nothing to hear with.
          if (e.error === "not-allowed" && !stream.current) return finish(false)
          if (LIVE_GIVES_UP.has(e.error)) liveGaveUp.current = true
        }
        // The browser ends continuous recognition on its own now and then; carry on unless we've
        // finished, the recognizer has given up, or it keeps ending at once (a loop of errors).
        rec.onend = () => {
          if (finished.current || recognition.current !== rec) return
          heard.current = text()
          pending.current = ""
          sessionBase.current = heard.current
          const now = performance.now()
          restarts = [...restarts.filter((t) => now - t < 3000), now]
          if (liveGaveUp.current || restarts.length > 4) {
            recognition.current = null
            return
          }
          try {
            run()
          } catch {
            recognition.current = null
          }
        }
        recognition.current = rec
        rec.start()
      }

      setInterim(carryOver)
      setStage("listening")
      setListening(true)
      try {
        run()
      } catch {
        // No live words this time: the microphone and the recording still hear you.
      }
    },
    [finish, openMic, record]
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
        if (lvl > 0.12) {
          lastVoice.current = now
          voiced.current++
        }
        const said = text()
        limit.current = soundsUnfinished(said) ? UNFINISHED_MS : PATIENCE_MS[callbacks.current.patience]
        const quiet = now - lastVoice.current
        let next: ListenStage = "listening"
        if (!said && !spoke()) {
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
    if (finished.current || (!text() && !spoke())) return 0
    return Math.min(1, Math.max(0, (performance.now() - lastVoice.current - 400) / (limit.current - 400)))
  }, [])
  const level = useCallback(() => smoothLevel.current, [])

  return { supported, listening, interim, stage, start, sendNow, endGrace, level, quiet }
}
