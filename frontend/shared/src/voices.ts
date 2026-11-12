/**
 * The voices he can speak in. The ids are the engine's (ai-engine/phronesis/voice/voices.py),
 * which maps each to a Mistral Voxtral voice or a Microsoft one. Each has a preview clip in
 * frontend/web/public/voices.
 */
export interface VoiceOption {
  id: string
  name: string
  accent: string
  manner: string
  recommended?: boolean
}

export const DEFAULT_VOICE = 'hugo'

export const VOICES: VoiceOption[] = [
  { id: 'hugo', name: 'Hugo', accent: 'British', manner: 'warm', recommended: true },
  { id: 'oliver', name: 'Oliver', accent: 'British', manner: 'calm' },
  { id: 'paul', name: 'Paul', accent: 'American', manner: 'confident' },
  { id: 'ryan', name: 'Ryan', accent: 'British', manner: 'friendly' },
  { id: 'thomas', name: 'Thomas', accent: 'British', manner: 'calm' },
  { id: 'chilemba', name: 'Chilemba', accent: 'Kenyan', manner: 'clear' },
  { id: 'elimu', name: 'Elimu', accent: 'Tanzanian', manner: 'relaxed' },
  { id: 'abeo', name: 'Abeo', accent: 'Nigerian', manner: 'warm' },
  { id: 'luke', name: 'Luke', accent: 'South African', manner: 'easy-going' },
]

/** Voices people may have chosen before the lineup changed, and the closest one now. */
const FORMER: Record<string, string> = {
  achird: 'ryan',
  algieba: 'thomas',
  umbriel: 'chilemba',
  charon: 'elimu',
  zubenelgenubi: 'elimu',
}

/** "British · friendly" */
export const describeVoice = (v: VoiceOption) => `${v.accent} · ${v.manner}`

/** A voice by id, a former one by its replacement, anything else the default. */
export const findVoice = (id: string | null | undefined) => {
  const key = FORMER[id ?? ''] ?? id
  return VOICES.find((v) => v.id === key) ?? VOICES.find((v) => v.id === DEFAULT_VOICE)!
}
