"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RiArrowGoBackLine, RiCameraSwitchLine, RiCloseLine, RiSendPlaneLine } from "@remixicon/react"
import { en } from "@phronesis/shared"
import { Button } from "@/components/ui/button"
import { clock } from "@/lib/media"
import { cn } from "@/lib/utils"

const t = en.camera

export type CameraMode = "photo" | "video" | "sound"

/** Recordings stop on their own: a video long enough to show a shake or smoke (about 4 MB), a sound up to a minute. */
const MAX_SECONDS = { video: 30, sound: 60 } as const
const TYPES = {
  video: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"],
  sound: ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"],
}
const BARS = 28

interface Capture {
  blob: Blob
  url: string
  seconds?: number
}

/**
 * The camera and recorder, inside the app: the screen becomes a viewfinder (or
 * a sound meter), you take a photo, record a video or record a sound, look or
 * listen back, then retake it, add it to what you're about to say, or send it
 * straight to him.
 *
 * Sounds are recorded raw: noise suppression and echo cancellation would
 * smooth away the very knock or squeal he needs to hear.
 *
 * `onUnavailable` fires when there's no camera or you refuse it, so the caller
 * can fall back to choosing a file.
 */
export function Camera({
  mode: initialMode,
  onClose,
  onDone,
  onUnavailable,
}: {
  mode: CameraMode
  onClose: () => void
  /** `send`: send it to him now; otherwise it waits beside the line. */
  onDone: (file: Blob, seconds: number | undefined, send: boolean) => void
  onUnavailable: () => void
}) {
  const [mode, setMode] = useState<CameraMode>(initialMode)
  const [facing, setFacing] = useState<"environment" | "user">("environment")
  const [cameras, setCameras] = useState(0)
  // Which camera setup is showing a picture; a new one is live once its stream arrives.
  const [liveFor, setLiveFor] = useState<string | null>(null)
  const live = liveFor === `${mode}-${facing}`
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [capture, setCapture] = useState<Capture | null>(null)

  const viewfinder = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<number | undefined>(undefined)
  const began = useRef(0)
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const unavailable = useRef(onUnavailable)
  useEffect(() => {
    unavailable.current = onUnavailable
  })

  // Open the camera (and, for video, the microphone); reopen when you flip cameras or switch mode.
  useEffect(() => {
    if (capture) return
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({
        video:
          mode === "sound" ? false : { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio:
          mode === "photo"
            ? false
            : mode === "sound"
              ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
              : true,
      })
      .then(async (s) => {
        if (cancelled) return s.getTracks().forEach((track) => track.stop())
        stream.current = s
        if (viewfinder.current) {
          viewfinder.current.srcObject = s
          await viewfinder.current.play().catch(() => {})
        }
        setLiveFor(`${mode}-${facing}`)
        if (mode === "sound") return
        const devices = await navigator.mediaDevices.enumerateDevices()
        setCameras(devices.filter((d) => d.kind === "videoinput").length)
      })
      .catch(() => {
        if (!cancelled) unavailable.current()
      })
    return () => {
      cancelled = true
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null
    }
  }, [facing, mode, capture])

  // The sound meter: how loud it is right now, as bars.
  useEffect(() => {
    if (mode !== "sound" || !live || capture || !stream.current) return
    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 256
    ctx.createMediaStreamSource(stream.current).connect(analyser)
    const data = new Uint8Array(analyser.frequencyBinCount)
    let frame = 0
    const draw = () => {
      analyser.getByteFrequencyData(data)
      bars.current.forEach((bar, i) => {
        if (bar) bar.style.transform = `scaleY(${Math.max(0.06, data[i * 2] / 255)})`
      })
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => {
      cancelAnimationFrame(frame)
      void ctx.close()
    }
  }, [mode, live, capture])

  const stopRecording = useCallback(() => {
    window.clearInterval(timer.current)
    if (recorder.current?.state === "recording") recorder.current.stop()
  }, [])

  // Leaving mid-recording throws it away.
  useEffect(() => () => {
    window.clearInterval(timer.current)
    if (recorder.current?.state === "recording") {
      recorder.current.onstop = null
      recorder.current.stop()
    }
  }, [])

  // Esc closes it, like its ✕; focus starts on the ✕ and goes back to where it was when it closes.
  const closeButton = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close.current()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      if (before?.isConnected) before.focus()
    }
  }, [])

  const takePhoto = () => {
    const video = viewfinder.current
    if (!video?.videoWidth) return
    const canvas = document.createElement("canvas")
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext("2d")?.drawImage(video, 0, 0)
    canvas.toBlob((blob) => blob && setCapture({ blob, url: URL.createObjectURL(blob) }), "image/jpeg", 0.9)
  }

  const startRecording = () => {
    const s = stream.current
    if (!s || mode === "photo") return
    const limit = MAX_SECONDS[mode]
    const mimeType = TYPES[mode].find((type) => MediaRecorder.isTypeSupported(type))
    const bitrate = mode === "video" ? { videoBitsPerSecond: 1_000_000 } : { audioBitsPerSecond: 32_000 }
    const r = new MediaRecorder(s, { ...(mimeType ? { mimeType } : {}), ...bitrate })
    chunks.current = []
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.current.push(e.data)
    }
    r.onstop = () => {
      setRecording(false)
      const blob = new Blob(chunks.current, { type: r.mimeType.split(";")[0] })
      chunks.current = []
      if (blob.size) setCapture({ blob, url: URL.createObjectURL(blob), seconds: (performance.now() - began.current) / 1000 })
    }
    began.current = performance.now()
    setSeconds(0)
    timer.current = window.setInterval(() => {
      const s = (performance.now() - began.current) / 1000
      setSeconds(s)
      if (s >= limit) stopRecording()
    }, 250)
    r.start()
    recorder.current = r
    setRecording(true)
  }

  const shutter = () => {
    if (mode === "photo") takePhoto()
    else if (recording) stopRecording()
    else startRecording()
  }

  const retake = () => {
    if (capture) URL.revokeObjectURL(capture.url)
    setCapture(null)
  }

  const finish = (send: boolean) => {
    if (!capture) return
    onDone(capture.blob, capture.seconds, send)
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t.title} className="ph-fade-in fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="relative flex-1 overflow-hidden">
        {capture ? (
          mode === "photo" ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimise
            <img src={capture.url} alt={t.photoTaken} className="size-full object-contain" />
          ) : mode === "sound" ? (
            <div className="flex size-full flex-col items-center justify-center gap-6 px-6">
              <span className="font-heading text-5xl font-semibold tabular-nums">{clock(capture.seconds)}</span>
              <audio src={capture.url} controls autoPlay className="w-full max-w-md" />
            </div>
          ) : (
            <video src={capture.url} controls autoPlay loop playsInline className="size-full object-contain" />
          )
        ) : mode === "sound" ? (
          <div className="flex size-full flex-col items-center justify-center gap-8 px-6">
            <div className="flex h-32 items-center gap-1.5" aria-hidden="true">
              {Array.from({ length: BARS }, (_, i) => (
                <span
                  key={i}
                  ref={(el) => {
                    bars.current[i] = el
                  }}
                  className={cn("h-full w-1.5 origin-center scale-y-[0.06]", recording ? "bg-red-500" : "bg-brand")}
                />
              ))}
            </div>
            <span className="font-heading text-5xl font-semibold tabular-nums">{clock(recording ? seconds : 0)}</span>
            <p className="max-w-xs text-center text-sm text-white/70">{t.soundHint}</p>
          </div>
        ) : (
          <video
            ref={viewfinder}
            muted
            playsInline
            className={cn("size-full object-cover", facing === "user" && "-scale-x-100")}
          />
        )}

        {!live && !capture && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-white/70">{t.starting}</p>
        )}

        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 pt-[calc(1rem+env(safe-area-inset-top))]">
          <Button
            ref={closeButton}
            variant="ghost"
            size="icon-lg"
            aria-label={t.close}
            onClick={onClose}
            className="bg-black/40 text-white hover:bg-black/60 hover:text-white"
          >
            <RiCloseLine />
          </Button>
          {recording && mode === "video" && (
            <span className="flex items-center gap-2 bg-black/50 px-3 py-1.5 text-sm font-semibold tabular-nums">
              <span className="size-2 animate-pulse bg-red-500" aria-hidden="true" />
              {clock(seconds)} / {clock(MAX_SECONDS.video)}
            </span>
          )}
          {cameras > 1 && !capture && !recording ? (
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t.flip}
              onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}
              className="bg-black/40 text-white hover:bg-black/60 hover:text-white"
            >
              <RiCameraSwitchLine />
            </Button>
          ) : (
            <span className="size-11" aria-hidden="true" />
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-5 bg-black px-4 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {capture ? (
          <div className="flex w-full max-w-md gap-3">
            <Button
              variant="ghost"
              size="lg"
              onClick={retake}
              className="text-white hover:bg-white/10 hover:text-white"
            >
              <RiArrowGoBackLine data-icon="inline-start" />
              {t.retake}
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={() => finish(false)}
              className="flex-1 border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              {t.add}
            </Button>
            <Button size="lg" onClick={() => finish(true)} className="flex-1">
              <RiSendPlaneLine data-icon="inline-start" />
              {t.send}
            </Button>
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-label={t.mode} className="flex gap-1">
              {(["photo", "video", "sound"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  disabled={recording}
                  onClick={() => setMode(m)}
                  className={cn(
                    "h-11 px-4 text-xs font-semibold tracking-widest uppercase transition-colors",
                    mode === m ? "bg-white text-black" : "text-white/70 hover:text-white"
                  )}
                >
                  {t.modes[m]}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={shutter}
              disabled={!live}
              aria-label={mode === "photo" ? t.takePhoto : recording ? t.stop : mode === "video" ? t.startVideo : t.startSound}
              className="flex size-18 items-center justify-center border-4 border-white outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40"
            >
              <span
                className={cn(
                  "transition-all",
                  mode === "photo" ? "size-13 bg-white" : recording ? "size-7 bg-red-500" : "size-13 bg-red-500"
                )}
              />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
