import { useCallback, useEffect, useRef, useState } from 'react'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio'
import { File, Paths } from 'expo-file-system'
import { backendUrl, withSession } from './backend'

/** Roughly how long he takes to say something, when his voice can't be heard (for the captions' pace). */
const msFor = (text: string) => Math.max(900, text.split(/\s+/).length * 280)

/** Sentences waiting together are voiced as one clip, up to about this long: fewer requests, fewer seams. */
const CLIP_CHARS = 220

/** How long a clip may take to start before his words go on without it. */
const START_TIMEOUT = 6000

type Line = { text: string; clip: Promise<string | null> | null }

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const id = setTimeout(done, ms)
    function done() {
      clearTimeout(id)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })

/**
 * His voice, one line at a time, through one player, in order. Only the line playing and the next
 * one are ever being fetched, so his voice service isn't flooded (it answers a flood with the backup
 * voice). `onLine` fires the moment a line is heard, with how long it lasts, so the captions land with
 * his voice. If his voice can't be fetched or played, the words still come, at speaking pace.
 *
 * Everything stops when the screen using it goes away: nothing of his keeps talking behind you.
 * `level()` is how loud he is right now (0-1), for the voice line.
 */
export function useVoice(onLine: (text: string, ms: number) => void, voice?: string) {
  const [speaking, setSpeaking] = useState(false)
  const queue = useRef<Line[]>([])
  const draining = useRef(false)
  const abort = useRef(new AbortController())
  const player = useRef<AudioPlayer | null>(null)
  const status = useRef<((s: AudioStatus) => void) | null>(null)
  const loudness = useRef(0)
  const playingSince = useRef(0)
  const onLineRef = useRef(onLine)
  const voiceRef = useRef(voice)
  useEffect(() => {
    onLineRef.current = onLine
    voiceRef.current = voice
  })

  const fetchClip = useCallback(async (text: string, signal: AbortSignal): Promise<string | null> => {
    try {
      const res = await withSession(`${backendUrl}/speak`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceRef.current }),
        signal,
      })
      if (!res.ok) return null
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (signal.aborted || !bytes.length) return null
      const type = res.headers.get('content-type') ?? ''
      const file = new File(Paths.cache, `his-voice-${Date.now()}-${Math.random().toString(36).slice(2)}.${type.includes('wav') ? 'wav' : 'mp3'}`)
      file.write(bytes)
      return file.uri
    } catch {
      return null
    }
  }, [])

  // The line playing and the one after it are fetched; the rest wait (and can still grow).
  const prefetch = useCallback(() => {
    const signal = abort.current.signal
    for (const line of queue.current.slice(0, 2)) line.clip ??= fetchClip(line.text, signal)
  }, [fetchClip])

  const getPlayer = useCallback(() => {
    if (player.current) return player.current
    const p = createAudioPlayer(null, { updateInterval: 100 })
    p.addListener('playbackStatusUpdate', (s) => status.current?.(s))
    // His real loudness (Android only measures it with microphone access; otherwise the line acts it out).
    p.addListener('audioSampleUpdate', (sample) => {
      const frames = sample.channels[0]?.frames ?? []
      let peak = 0
      for (let i = 0; i < frames.length; i += 4) peak = Math.max(peak, Math.abs(frames[i]))
      loudness.current = Math.min(1, peak * 1.6)
    })
    try {
      p.setAudioSamplingEnabled(true)
    } catch {
      // No sampling here: the line moves on its own.
    }
    player.current = p
    return p
  }, [])

  /** Plays a clip; settles with its length once it has finished (or was stopped), 0 if it never started. */
  const play = useCallback(
    (uri: string, signal: AbortSignal, onStart: (ms: number) => void) =>
      new Promise<number>((resolve) => {
        const p = getPlayer()
        let started = 0
        const done = () => {
          status.current = null
          clearTimeout(timer)
          signal.removeEventListener('abort', done)
          resolve(started)
        }
        const timer = setTimeout(() => !started && done(), START_TIMEOUT)
        status.current = (s) => {
          if (!started && s.playing && s.duration > 0) {
            started = s.duration * 1000
            playingSince.current = Date.now()
            onStart(started)
          }
          if (s.didJustFinish) done()
        }
        signal.addEventListener('abort', done)
        p.replace({ uri })
        p.play()
      }),
    [getPlayer]
  )

  const drain = useCallback(async () => {
    if (draining.current) return
    draining.current = true
    const signal = abort.current.signal
    while (queue.current.length && !signal.aborted) {
      prefetch()
      const line = queue.current[0]
      const uri = await line.clip
      if (signal.aborted) break
      queue.current.shift()
      prefetch() // the next line loads while this one is heard
      const heard = (ms: number) => {
        setSpeaking(true)
        onLineRef.current(line.text, ms)
      }
      const played = uri ? await play(uri, signal, heard) : 0
      if (uri) {
        try {
          new File(uri).delete()
        } catch {
          // already gone
        }
      }
      if (!played && !signal.aborted) {
        const ms = msFor(line.text)
        heard(ms)
        await wait(ms, signal)
      }
    }
    if (signal.aborted) return // stop() has reset everything already
    draining.current = false
    playingSince.current = 0
    setSpeaking(false)
  }, [play, prefetch])

  const say = useCallback(
    (text: string) => {
      const last = queue.current.at(-1)
      // Not fetched yet: it simply grows, so a reply arriving quickly becomes a few longer clips.
      if (last && !last.clip && last.text.length + text.length < CLIP_CHARS) last.text += ` ${text}`
      else queue.current.push({ text, clip: null })
      void drain()
    },
    [drain]
  )

  /** Stop mid-word: you interrupted him, or left. */
  const stop = useCallback(() => {
    abort.current.abort()
    abort.current = new AbortController()
    queue.current = []
    draining.current = false
    playingSince.current = 0
    status.current = null
    try {
      player.current?.pause()
    } catch {
      // released already
    }
    setSpeaking(false)
  }, [])

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers' }).catch(() => {})
    return () => {
      abort.current.abort()
      queue.current = []
      status.current = null
      player.current?.remove()
      player.current = null
    }
  }, [])

  /** How loud he is now, 0-1: measured when the phone allows it, otherwise a speaking rhythm. */
  const level = useCallback(() => {
    if (!playingSince.current) return 0
    if (loudness.current > 0.02) return loudness.current
    const s = (Date.now() - playingSince.current) / 1000
    return 0.45 + 0.3 * Math.sin(s * 9.1) * Math.sin(s * 2.3) + 0.15 * Math.sin(s * 23)
  }, [])

  return { say, stop, speaking, level }
}
