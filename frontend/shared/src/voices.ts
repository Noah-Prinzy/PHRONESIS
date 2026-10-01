/**
 * The voices he can speak in. The ids are the engine's (ai-engine/phronesis/voice/voices.py),
 * where each one's accent, manner and fallback voice live.
 */
export interface VoiceOption {
  id: string
  name: string
  accent: string
  manner: string
  recommended?: boolean
}

export const DEFAULT_VOICE = 'achird'

export const VOICES: VoiceOption[] = [
  { id: 'achird', name: 'Achird', accent: 'Slight British', manner: 'friendly', recommended: true },
  { id: 'algieba', name: 'Algieba', accent: 'British', manner: 'smooth and warm' },
  { id: 'charon', name: 'Charon', accent: 'Ugandan', manner: 'calm and warm' },
  { id: 'umbriel', name: 'Umbriel', accent: 'Kenyan', manner: 'easy-going' },
  { id: 'chilemba', name: 'Chilemba', accent: 'Kenyan', manner: 'clear' },
  { id: 'zubenelgenubi', name: 'Zubenelgenubi', accent: 'Tanzanian', manner: 'casual' },
]

/** "Slight British · friendly" */
export const describeVoice = (v: VoiceOption) => `${v.accent} · ${v.manner}`

export const findVoice = (id: string | null | undefined) =>
  VOICES.find((v) => v.id === id) ?? VOICES.find((v) => v.id === DEFAULT_VOICE)!
