import { useCallback, useEffect, useRef, useState } from 'react'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { File, Paths } from 'expo-file-system'
import { backendUrl, withSession } from './backend'

/** Roughly how long he takes to say something, when his voice can't be heard (for the captions' pace). */
const msFor = (text: string) => Math.max(900, text.length * 55)

/**
 * His voice, one sentence at a time and in order. `onLine` fires as each sentence starts, with how long
 * it takes to say, so the captions land with his voice. If his voice can't be fetched or played, the
 * words still come, at speaking pace.
 */
export function useVoice(onLine: (text: string, ms: number) => void, voice?: string) {
  const queue = useRef<Promise<void>>(Promise.resolve())
  const generation = useRef(0)
  const player = useRef<AudioPlayer | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const pending = useRef(0)
  const onLineRef = useRef(onLine)
  useEffect(() => {
    onLineRef.current = onLine
  })

  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
    return () => player.current?.remove()
  }, [])

  // Fetching starts at once, so the next sentence is ready when the one before ends.
  const fetchClip = useCallback(
    async (text: string): Promise<string | null> => {
      try {
        const res = await withSession(`${backendUrl}/speak`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, voice }),
        })
        if (!res.ok) return null
        const type = res.headers.get('content-type') ?? ''
        const file = new File(Paths.cache, `his-voice-${Date.now()}-${Math.random().toString(36).slice(2)}.${type.includes('wav') ? 'wav' : 'mp3'}`)
        file.write(new Uint8Array(await res.arrayBuffer()))
        return file.uri
      } catch {
        return null
      }
    },
    [voice]
  )

  // Resolves when the sentence playing now has been said (or was cut off).
  const finished = useRef<(() => void) | null>(null)
  const play = (uri: string) =>
    new Promise<number>((resolve) => {
      const p = createAudioPlayer(uri)
      player.current?.remove()
      player.current = p
      let started = false
      const sub = p.addListener('playbackStatusUpdate', (s) => {
        if (!started && s.isLoaded && s.duration > 0) {
          started = true
          resolve(s.duration * 1000)
        }
        if (s.didJustFinish) {
          sub.remove()
          finished.current?.()
        }
      })
      p.play()
      // A clip that never reports back still lets the words through.
      setTimeout(() => !started && resolve(0), 2500)
    })

  const say = useCallback(
    (text: string) => {
      const mine = generation.current
      const clip = fetchClip(text)
      pending.current += 1
      setSpeaking(true)
      queue.current = queue.current.then(async () => {
        if (mine !== generation.current) return
        const uri = await clip
        if (mine !== generation.current) return
        if (!uri) {
          const ms = msFor(text)
          onLineRef.current(text, ms)
          await new Promise((r) => setTimeout(r, ms))
        } else {
          const done = new Promise<void>((r) => (finished.current = r))
          const ms = await play(uri)
          onLineRef.current(text, ms || msFor(text))
          await Promise.race([done, new Promise((r) => setTimeout(r, (ms || msFor(text)) + 1500))])
          try {
            new File(uri).delete()
          } catch {
            // already gone
          }
        }
        // Cut off meanwhile: stop() has already reset the count.
        if (mine !== generation.current) return
        pending.current -= 1
        if (pending.current === 0) setSpeaking(false)
      })
    },
    [fetchClip]
  )

  const stop = useCallback(() => {
    generation.current += 1
    pending.current = 0
    queue.current = Promise.resolve()
    player.current?.pause()
    finished.current?.()
    setSpeaking(false)
  }, [])

  return { say, stop, speaking }
}
