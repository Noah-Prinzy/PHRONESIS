/** Every word the apps show goes through here, so Luganda is a new file, not a rewrite. */
export const en = {
  status: {
    title: 'Phronesis',
    backend: 'Backend',
    database: 'Database',
    engine: 'AI engine',
  },
} as const

export type Copy = typeof en
