/** Every word the apps show goes through here, so Luganda is a new file, not a rewrite. */
export const en = {
  tagline: 'Your car, understood.',
  intro: {
    begin: 'Tap to begin',
    skip: 'Tap to skip',
  },
  status: {
    title: 'Phronesis',
    backend: 'Backend',
    database: 'Database',
    engine: 'AI engine',
  },
  greeting: {
    morning: 'Good morning.',
    afternoon: 'Good afternoon.',
    evening: 'Good evening.',
    ask: 'How can I help you?',
  },
  suggestions: {
    problem: 'Something’s wrong with my car',
    buy: 'Help me buy a car',
  },
  voice: {
    tapToTalk: 'Tap the line to talk',
    listening: 'Listening',
    pausing: 'Still listening · take your time',
    finishing: 'Answering when you’re done · tap to send now',
    thinking: 'Thinking',
    speaking: 'Tap the line to cut in',
    notSupported: 'Voice input isn’t available in this browser. Type instead.',
  },
  controls: {
    talk: 'Talk to Phronesis',
    stop: 'Stop listening',
    interrupt: 'Interrupt Phronesis',
    type: 'Type instead',
    send: 'Send',
    transcript: 'Transcript',
    messagePlaceholder: 'Tell him what’s going on',
  },
  errors: {
    unreachable: 'I can’t reach my thinking right now. Try again in a moment.',
    interrupted: 'I lost my train of thought there.',
  },
  transcript: {
    title: 'Transcript',
    you: 'You',
    him: 'Phronesis',
    empty: 'Nothing said yet.',
  },
} as const

export type Copy = typeof en
